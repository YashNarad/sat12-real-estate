import { describe, expect, it } from "vitest";

import {
  PRODUCTION_SUPABASE_HOSTNAME,
  getPublicSupabaseEnvironment,
  getTrustedSiteOrigin,
  isOfflineLocalDev,
  resolveSupabaseImageRemotePatterns,
} from "./config";

describe("Supabase public environment", () => {
  it("returns only the project URL and publishable key", () => {
    expect(
      getPublicSupabaseEnvironment({
        NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
        SUPABASE_SERVICE_ROLE_KEY: "must-not-leak",
      }),
    ).toEqual({
      url: "https://abcdefghijklmnopqrst.supabase.co",
      publishableKey: "publishable-key",
    });
  });

  it("rejects missing, malformed, non-HTTPS, or non-Supabase public URLs", () => {
    expect(() => getPublicSupabaseEnvironment({})).toThrow("NEXT_PUBLIC_SUPABASE_URL");
    expect(() =>
      getPublicSupabaseEnvironment({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
      }),
    ).toThrow("HTTPS");
    expect(() =>
      getPublicSupabaseEnvironment({
        NEXT_PUBLIC_SUPABASE_URL: "http://abcdefghijklmnopqrst.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
      }),
    ).toThrow("HTTPS");
    expect(() =>
      getPublicSupabaseEnvironment({
        NEXT_PUBLIC_SUPABASE_URL: "https://evil.example",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
      }),
    ).toThrow("supabase.co");
    expect(() =>
      getPublicSupabaseEnvironment({
        NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co/extra",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
      }),
    ).toThrow("supabase.co");
  });

  it("allows the production Supabase project in Vercel Production and local development", () => {
    expect(
      getPublicSupabaseEnvironment({
        VERCEL_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_SUPABASE_HOSTNAME}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "prod-key",
      }),
    ).toEqual({
      url: `https://${PRODUCTION_SUPABASE_HOSTNAME}`,
      publishableKey: "prod-key",
    });

    expect(
      getPublicSupabaseEnvironment({
        NODE_ENV: "development",
        NEXT_PUBLIC_SUPABASE_URL: "https://devprojectrefabcdefgh.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "dev-key",
      }),
    ).toEqual({
      url: "https://devprojectrefabcdefgh.supabase.co",
      publishableKey: "dev-key",
    });
  });

  it("fails closed in Vercel Preview when pointing to Production or missing staging config", () => {
    expect(() =>
      getPublicSupabaseEnvironment({
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_SUPABASE_HOSTNAME}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "key",
      }),
    ).toThrow(/Vercel Preview cannot connect to the production Supabase project/);

    expect(() =>
      getPublicSupabaseEnvironment({
        NEXT_PUBLIC_VERCEL_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: `HTTPS://${PRODUCTION_SUPABASE_HOSTNAME.toUpperCase()}.`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "key",
      }),
    ).toThrow(/Vercel Preview cannot connect to the production Supabase project/);

    expect(() =>
      getPublicSupabaseEnvironment({
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "key",
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL is required in Vercel Preview/);

    expect(
      getPublicSupabaseEnvironment({
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectrefabcd.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "staging-key",
      }),
    ).toEqual({
      url: "https://stagingprojectrefabcd.supabase.co",
      publishableKey: "staging-key",
    });
  });
});

describe("Supabase Next.js image remotePatterns", () => {
  it("resolves the configured staging or production Supabase hostname with strict property-images path", () => {
    expect(
      resolveSupabaseImageRemotePatterns({
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectrefabcd.supabase.co",
      }),
    ).toEqual([
      {
        protocol: "https",
        hostname: "stagingprojectrefabcd.supabase.co",
        pathname: "/storage/v1/object/sign/property-images/**",
      },
    ]);

    expect(
      resolveSupabaseImageRemotePatterns({
        VERCEL_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_SUPABASE_HOSTNAME}`,
      }),
    ).toEqual([
      {
        protocol: "https",
        hostname: PRODUCTION_SUPABASE_HOSTNAME,
        pathname: "/storage/v1/object/sign/property-images/**",
      },
    ]);
  });

  it("rejects production hostname or missing URL in Vercel Preview without falling back", () => {
    expect(() =>
      resolveSupabaseImageRemotePatterns({
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_SUPABASE_HOSTNAME}`,
      }),
    ).toThrow(/Vercel Preview cannot connect to the production Supabase project/);

    expect(() =>
      resolveSupabaseImageRemotePatterns({
        VERCEL_ENV: "preview",
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL is required in Vercel Preview/);
  });

  it("rejects arbitrary external hosts and non-HTTPS URLs", () => {
    expect(() =>
      resolveSupabaseImageRemotePatterns({
        NEXT_PUBLIC_SUPABASE_URL: "https://evil.example",
      }),
    ).toThrow(/supabase\.co/);

    expect(() =>
      resolveSupabaseImageRemotePatterns({
        NEXT_PUBLIC_SUPABASE_URL: "http://stagingprojectrefabcd.supabase.co",
      }),
    ).toThrow(/HTTPS/);
  });
});

describe("offline local development mode", () => {
  it("activates only when NODE_ENV=development, SAT12_OFFLINE_LOCAL_DEV=true, and VERCEL_ENV is unset or development", () => {
    expect(
      isOfflineLocalDev({ NODE_ENV: "development", SAT12_OFFLINE_LOCAL_DEV: "true" }),
    ).toBe(true);
    expect(
      isOfflineLocalDev({
        NODE_ENV: "development",
        VERCEL_ENV: "development",
        SAT12_OFFLINE_LOCAL_DEV: "true",
      }),
    ).toBe(true);
    expect(
      isOfflineLocalDev({ NODE_ENV: "development", SAT12_OFFLINE_LOCAL_DEV: "false" }),
    ).toBe(false);
    expect(isOfflineLocalDev({ NODE_ENV: "development" })).toBe(false);
  });

  it("never activates in Vercel Preview, Vercel Production, or production builds", () => {
    expect(
      isOfflineLocalDev({
        NODE_ENV: "development",
        VERCEL_ENV: "preview",
        SAT12_OFFLINE_LOCAL_DEV: "true",
      }),
    ).toBe(false);
    expect(
      isOfflineLocalDev({
        NODE_ENV: "development",
        NEXT_PUBLIC_VERCEL_ENV: "preview",
        SAT12_OFFLINE_LOCAL_DEV: "true",
      }),
    ).toBe(false);
    expect(
      isOfflineLocalDev({
        NODE_ENV: "development",
        VERCEL_ENV: "production",
        SAT12_OFFLINE_LOCAL_DEV: "true",
      }),
    ).toBe(false);
    expect(
      isOfflineLocalDev({
        NODE_ENV: "production",
        SAT12_OFFLINE_LOCAL_DEV: "true",
      }),
    ).toBe(false);
    expect(
      isOfflineLocalDev({
        NODE_ENV: "development",
        VERCEL: "1",
        SAT12_OFFLINE_LOCAL_DEV: "true",
      }),
    ).toBe(false);
  });

  it("does not require Supabase URL or publishable key in offline mode and avoids production fallback", () => {
    const offlineEnv = { NODE_ENV: "development", SAT12_OFFLINE_LOCAL_DEV: "true" };
    const result = getPublicSupabaseEnvironment(offlineEnv);
    expect(result.url).not.toContain(PRODUCTION_SUPABASE_HOSTNAME);
    expect(resolveSupabaseImageRemotePatterns(offlineEnv)).toEqual([]);
  });
});

describe("trusted SAT12 site origin", () => {
  it("accepts an HTTPS origin without path, credentials, query, or fragment", () => {
    expect(
      getTrustedSiteOrigin({
        NEXT_PUBLIC_SITE_URL: "https://sat12.example",
        NODE_ENV: "production",
      }),
    ).toBe("https://sat12.example");
  });

  it.each([
    "http://sat12.example",
    "https://user:password@sat12.example",
    "https://sat12.example/auth/callback",
    "https://sat12.example?next=https://evil.example",
    "https://sat12.example#fragment",
  ])("rejects an unsafe configured site URL: %s", (url) => {
    expect(() =>
      getTrustedSiteOrigin({ NEXT_PUBLIC_SITE_URL: url, NODE_ENV: "production" }),
    ).toThrow(/NEXT_PUBLIC_SITE_URL/);
  });

  it("uses localhost only outside production and requires explicit production configuration", () => {
    expect(getTrustedSiteOrigin({ NODE_ENV: "test" })).toBe("http://localhost:3000");
    expect(() => getTrustedSiteOrigin({ NODE_ENV: "production" })).toThrow(
      /NEXT_PUBLIC_SITE_URL/,
    );
  });
});
