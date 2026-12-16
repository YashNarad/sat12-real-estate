import { afterEach, describe, expect, it, vi } from "vitest";

import { executeEnquiryRuntimeDiagnostic } from "./runtime-diagnostic";

const VALID_32_BYTE_KEY = Buffer.alloc(32, 7).toString("base64");
const VALID_UPSTASH_URL = "https://sat12-enquiries.upstash.io";
const VALID_UPSTASH_TOKEN = "secret-upstash-token-do-not-expose";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("executeEnquiryRuntimeDiagnostic", () => {
  it("fails closed for offline local development mode", async () => {
    const createRedisClient = vi.fn();
    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => true,
      authorizeAdmin: vi.fn(),
      createRedisClient,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("FORBIDDEN");
    expect(result.hmac).toBe("SKIPPED");
    expect(result.upstash).toBe("SKIPPED");
    expect(createRedisClient).not.toHaveBeenCalled();
  });

  it("rejects unauthorized or anonymous callers before inspecting secrets", async () => {
    const createRedisClient = vi.fn();
    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => {
        throw new Error("ADMIN_REQUIRED");
      },
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
    });

    expect(result).toEqual({
      ok: false,
      code: "FORBIDDEN",
      gates: "FAIL",
      hmac: "SKIPPED",
      upstash: "SKIPPED",
      message: "Administrator access is required to run runtime diagnostics.",
    });
    expect(createRedisClient).not.toHaveBeenCalled();
  });

  it("refuses to run when SAT12_ENQUIRIES_ENABLED is true", async () => {
    const createRedisClient = vi.fn();
    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "true",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("GATES_NOT_OFF");
    expect(result.gates).toBe("FAIL");
    expect(result.hmac).toBe("SKIPPED");
    expect(result.upstash).toBe("SKIPPED");
    expect(createRedisClient).not.toHaveBeenCalled();
  });

  it("returns PASS for valid 32-byte Base64 HMAC key and Upstash Redis.ping() returning PONG without exposing secrets", async () => {
    const createRedisClient = vi.fn((config: { url: string; token: string; signal: AbortSignal }) => {
      expect(config.url).toBe(VALID_UPSTASH_URL);
      expect(config.token).toBe(VALID_UPSTASH_TOKEN);
      expect(config.signal).toBeInstanceOf(AbortSignal);
      return {
        ping: vi.fn(async () => "PONG"),
      };
    });

    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
    });

    expect(result.ok).toBe(true);
    expect(result.code).toBe("OK");
    expect(result.gates).toBe("OFF");
    expect(result.hmac).toBe("PASS");
    expect(result.upstash).toBe("PASS");

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(VALID_32_BYTE_KEY);
    expect(serialized).not.toContain(VALID_UPSTASH_URL);
    expect(serialized).not.toContain(VALID_UPSTASH_TOKEN);
  });

  it("rejects non-PONG responses from Redis.ping()", async () => {
    const createRedisClient = vi.fn(() => ({
      ping: vi.fn(async () => "OK"),
    }));

    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("FAILED");
    expect(result.upstash).toBe("FAIL");
  });

  it("reports hmac FAIL when HMAC key is missing, malformed, or not 32 decoded bytes", async () => {
    const shortKey = Buffer.alloc(16, 1).toString("base64");
    const createRedisClient = vi.fn(() => ({
      ping: vi.fn(async () => "PONG"),
    }));

    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: shortKey,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("FAILED");
    expect(result.gates).toBe("OFF");
    expect(result.hmac).toBe("FAIL");
    expect(result.upstash).toBe("PASS");
    expect(JSON.stringify(result)).not.toContain(shortKey);
  });

  it.each([
    ["HTTP URL", "http://sat12-enquiries.upstash.io"],
    ["unexpected hostname", "https://untrusted-example.com"],
    ["embedded credentials", "https://user:pass@sat12-enquiries.upstash.io"],
    ["non-default port", "https://sat12-enquiries.upstash.io:8443"],
    ["non-root path", "https://sat12-enquiries.upstash.io/custom"],
    ["query string", "https://sat12-enquiries.upstash.io/?foo=bar"],
    ["empty query", "https://sat12-enquiries.upstash.io/?"],
    ["fragment", "https://sat12-enquiries.upstash.io/#frag"],
    ["empty fragment", "https://sat12-enquiries.upstash.io/#"],
  ])("rejects invalid Upstash URL (%s) without calling Redis client", async (_label, badUrl) => {
    const createRedisClient = vi.fn();

    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: badUrl,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("FAILED");
    expect(result.upstash).toBe("FAIL");
    expect(createRedisClient).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain(badUrl);
  });

  it("configures @upstash/redis with zero retries so a network error makes exactly one request attempt", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED ${VALID_UPSTASH_URL}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("FAILED");
    expect(result.upstash).toBe("FAIL");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain("ECONNREFUSED");
    expect(JSON.stringify(result)).not.toContain(VALID_UPSTASH_URL);
  });

  it("reports upstash FAIL on Redis.ping() error without leaking credentials or exception details", async () => {
    const createRedisClient = vi.fn(() => ({
      ping: vi.fn(async () => {
        throw new Error(`AUTH_FAILED ${VALID_UPSTASH_URL} token=${VALID_UPSTASH_TOKEN}`);
      }),
    }));

    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("FAILED");
    expect(result.gates).toBe("OFF");
    expect(result.hmac).toBe("PASS");
    expect(result.upstash).toBe("FAIL");

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("AUTH_FAILED");
    expect(serialized).not.toContain(VALID_UPSTASH_URL);
    expect(serialized).not.toContain(VALID_UPSTASH_TOKEN);
  });

  it("enforces timeoutMs and aborts the signal when Redis.ping() hangs", async () => {
    let observedSignal: AbortSignal | undefined;
    const createRedisClient = vi.fn((config: { url: string; token: string; signal: AbortSignal }) => {
      observedSignal = config.signal;
      return {
        ping: vi.fn(() => new Promise(() => {})),
      };
    });

    const result = await executeEnquiryRuntimeDiagnostic({
      isOffline: () => false,
      authorizeAdmin: async () => ({ userId: "admin-1", role: "admin" }),
      environment: {
        SAT12_ENQUIRIES_ENABLED: "false",
        SAT12_RATE_LIMIT_HMAC_KEY: VALID_32_BYTE_KEY,
        UPSTASH_REDIS_REST_URL: VALID_UPSTASH_URL,
        UPSTASH_REDIS_REST_TOKEN: VALID_UPSTASH_TOKEN,
      },
      createRedisClient,
      timeoutMs: 25,
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("FAILED");
    expect(result.upstash).toBe("FAIL");
    expect(observedSignal?.aborted).toBe(true);
  });
});
