import "server-only";

import { Redis } from "@upstash/redis";

import { requireAdmin } from "@/features/auth/authorization";
import { isOfflineLocalDev } from "@/lib/supabase/config";

export interface EnquiryRuntimeDiagnosticResult {
  ok: boolean;
  code: "IDLE" | "OK" | "FORBIDDEN" | "GATES_NOT_OFF" | "FAILED";
  gates: "OFF" | "FAIL";
  hmac: "PASS" | "FAIL" | "SKIPPED";
  upstash: "PASS" | "FAIL" | "SKIPPED";
  message: string;
}

type DiagnosticEnvironment = Readonly<Record<string, string | undefined>>;

export interface UpstashPingClient {
  ping(): Promise<unknown>;
}

export interface EnquiryRuntimeDiagnosticOverrides {
  environment?: DiagnosticEnvironment;
  authorizeAdmin?: () => Promise<unknown>;
  isOffline?: () => boolean;
  createRedisClient?: (config: {
    url: string;
    token: string;
    signal: AbortSignal;
  }) => UpstashPingClient;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 1500;

function isValidBase64HmacKey(secret: string | undefined): boolean {
  if (!secret || !/^[A-Za-z0-9+/]+={0,2}$/u.test(secret) || secret.length % 4 !== 0) {
    return false;
  }
  try {
    return Buffer.from(secret, "base64").length === 32;
  } catch {
    return false;
  }
}

function parseUpstashPingOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl || rawUrl !== rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== "https:" ||
      !parsed.hostname.endsWith(".upstash.io") ||
      parsed.hostname === ".upstash.io" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.port !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== "" ||
      rawUrl.includes("?") ||
      rawUrl.includes("#")
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function defaultCreateRedisClient(config: {
  url: string;
  token: string;
  signal: AbortSignal;
}): UpstashPingClient {
  return new Redis({
    url: config.url,
    token: config.token,
    retry: { retries: 0 },
    cache: "no-store",
    signal: config.signal,
  });
}

async function pingUpstash(
  environment: DiagnosticEnvironment,
  createRedisClient: NonNullable<EnquiryRuntimeDiagnosticOverrides["createRedisClient"]>,
  timeoutMs: number,
): Promise<"PASS" | "FAIL"> {
  const origin = parseUpstashPingOrigin(environment.UPSTASH_REDIS_REST_URL);
  const token = environment.UPSTASH_REDIS_REST_TOKEN;
  if (!origin || !token) return "FAIL";

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Upstash ping timed out"));
    }, timeoutMs);
    timer.unref?.();
  });

  try {
    const client = createRedisClient({
      url: origin,
      token,
      signal: controller.signal,
    });
    const result = await Promise.race([client.ping(), timeoutPromise]);
    return result === "PONG" ? "PASS" : "FAIL";
  } catch {
    return "FAIL";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function executeEnquiryRuntimeDiagnostic(
  overrides?: EnquiryRuntimeDiagnosticOverrides,
): Promise<EnquiryRuntimeDiagnosticResult> {
  const offline = overrides?.isOffline ?? isOfflineLocalDev;
  if (offline()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      gates: "FAIL",
      hmac: "SKIPPED",
      upstash: "SKIPPED",
      message: "Runtime diagnostics are disabled in offline local development mode.",
    };
  }

  try {
    const authorizeAdmin = overrides?.authorizeAdmin ?? (() => requireAdmin());
    await authorizeAdmin();
  } catch {
    return {
      ok: false,
      code: "FORBIDDEN",
      gates: "FAIL",
      hmac: "SKIPPED",
      upstash: "SKIPPED",
      message: "Administrator access is required to run runtime diagnostics.",
    };
  }

  const environment = overrides?.environment ?? process.env;
  if (environment.SAT12_ENQUIRIES_ENABLED === "true") {
    return {
      ok: false,
      code: "GATES_NOT_OFF",
      gates: "FAIL",
      hmac: "SKIPPED",
      upstash: "SKIPPED",
      message: "Diagnostic skipped because SAT12_ENQUIRIES_ENABLED is enabled. Keep both gates OFF before running.",
    };
  }

  const hmac: "PASS" | "FAIL" = isValidBase64HmacKey(environment.SAT12_RATE_LIMIT_HMAC_KEY)
    ? "PASS"
    : "FAIL";
  const timeoutMs =
    overrides?.timeoutMs && Number.isSafeInteger(overrides.timeoutMs) && overrides.timeoutMs > 0
      ? overrides.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  const upstash = await pingUpstash(
    environment,
    overrides?.createRedisClient ?? defaultCreateRedisClient,
    timeoutMs,
  );
  const ok = hmac === "PASS" && upstash === "PASS";

  return {
    ok,
    code: ok ? "OK" : "FAILED",
    gates: "OFF",
    hmac,
    upstash,
    message: ok
      ? "Application gate is OFF, HMAC key is valid (32-byte Base64), and Upstash PING returned PONG. (Database gate has no runtime read RPC and must remain OFF via SQL.)"
      : "One or more runtime checks failed. No secret values were exposed.",
  };
}
