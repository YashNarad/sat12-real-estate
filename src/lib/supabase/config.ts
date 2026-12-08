export const PRODUCTION_SUPABASE_PROJECT_REF = "mveicefdvdgeyxalgnue";
export const PRODUCTION_SUPABASE_HOSTNAME = `${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`;
const PROPERTY_IMAGE_REMOTE_PATHNAME = "/storage/v1/object/sign/property-images/**";

function runtimeEnvironmentName(environment: Record<string, string | undefined>) {
  return environment.VERCEL_ENV?.trim() || environment.NEXT_PUBLIC_VERCEL_ENV?.trim() || undefined;
}

export function isOfflineLocalDev(
  environment: Record<string, string | undefined> = process.env,
): boolean {
  if (environment.SAT12_OFFLINE_LOCAL_DEV !== "true") return false;
  if (environment.NODE_ENV !== "development") return false;
  const runtimeEnv = runtimeEnvironmentName(environment);
  if (runtimeEnv !== undefined && runtimeEnv !== "development") return false;
  if (environment.VERCEL === "1" && runtimeEnv !== "development") return false;
  return true;
}

export function parseValidatedSupabaseUrl(
  url: string | undefined,
  environment: Record<string, string | undefined> = process.env,
) {
  const runtimeEnv = runtimeEnvironmentName(environment);
  if (!url?.trim()) {
    throw new Error(
      runtimeEnv === "preview"
        ? "NEXT_PUBLIC_SUPABASE_URL is required in Vercel Preview and must point to a separate staging Supabase project."
        : "NEXT_PUBLIC_SUPABASE_URL is required.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid HTTPS URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must use HTTPS.");
  }

  const normalizedHostname = parsed.hostname.replace(/\.+$/u, "").toLowerCase();
  if (
    parsed.username ||
    parsed.password ||
    parsed.port ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    !normalizedHostname.endsWith(".supabase.co") ||
    normalizedHostname.length <= ".supabase.co".length ||
    normalizedHostname.includes("*")
  ) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL must be an HTTPS *.supabase.co origin without credentials, port, path, query, or fragment.",
    );
  }

  if (runtimeEnv === "preview" && normalizedHostname === PRODUCTION_SUPABASE_HOSTNAME) {
    throw new Error(
      "Vercel Preview cannot connect to the production Supabase project. Configure Preview environment variables for a separate staging Supabase project.",
    );
  }

  return {
    origin: parsed.origin,
    hostname: normalizedHostname,
  };
}

export function resolveSupabaseImageRemotePatterns(
  environment: Record<string, string | undefined> = process.env,
) {
  const runtimeEnv = runtimeEnvironmentName(environment);
  const rawUrl = environment.NEXT_PUBLIC_SUPABASE_URL;
  if (!rawUrl?.trim()) {
    if (isOfflineLocalDev(environment)) {
      return [];
    }
    if (runtimeEnv === "preview") {
      throw new Error(
        "NEXT_PUBLIC_SUPABASE_URL is required in Vercel Preview and must point to a separate staging Supabase project.",
      );
    }
    if (runtimeEnv === "production") {
      throw new Error("NEXT_PUBLIC_SUPABASE_URL is required in Vercel Production.");
    }
    return [
      {
        protocol: "https" as const,
        hostname: PRODUCTION_SUPABASE_HOSTNAME,
        pathname: PROPERTY_IMAGE_REMOTE_PATHNAME,
      },
    ];
  }

  const { hostname } = parseValidatedSupabaseUrl(rawUrl, environment);
  return [
    {
      protocol: "https" as const,
      hostname,
      pathname: PROPERTY_IMAGE_REMOTE_PATHNAME,
    },
  ];
}

export function getPublicSupabaseEnvironment(
  environment: Record<string, string | undefined> = process.env,
) {
  const url = environment.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = environment.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (isOfflineLocalDev(environment)) {
    if (url?.trim()) {
      parseValidatedSupabaseUrl(url, environment);
    }
    return {
      url: url?.trim() || "https://offline-local.supabase.co",
      publishableKey: publishableKey?.trim() || "offline-local-dev-disabled",
    };
  }
  parseValidatedSupabaseUrl(url, environment);
  if (!publishableKey?.trim()) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required.");
  }
  return { url: url!.trim(), publishableKey: publishableKey.trim() };
}

export function getTrustedSiteOrigin(
  environment: Record<string, string | undefined> = process.env,
) {
  const configured = environment.NEXT_PUBLIC_SITE_URL;
  if (!configured) {
    if (environment.NODE_ENV === "production") {
      throw new Error("NEXT_PUBLIC_SITE_URL is required in production.");
    }
    return "http://localhost:3000";
  }

  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error("NEXT_PUBLIC_SITE_URL must be a valid trusted origin.");
  }

  const isLocalhost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (
    (!isLocalhost && parsed.protocol !== "https:") ||
    (isLocalhost && parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      "NEXT_PUBLIC_SITE_URL must be an HTTPS origin without credentials, path, query, or fragment.",
    );
  }

  return parsed.origin;
}
