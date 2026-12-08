import { afterEach, describe, expect, it, vi } from "vitest";

const { createSupabaseBrowserClient } = vi.hoisted(() => ({
  createSupabaseBrowserClient: vi.fn((url: string, key: string) => ({ url, key })),
}));

vi.mock("@supabase/ssr", () => ({
  createBrowserClient: createSupabaseBrowserClient,
}));

import { createBrowserClient } from "./browser";
import { PRODUCTION_SUPABASE_HOSTNAME } from "./config";

describe("createBrowserClient", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    createSupabaseBrowserClient.mockClear();
  });

  it("rejects the production Supabase project when running in Vercel Preview", () => {
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "preview");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `https://${PRODUCTION_SUPABASE_HOSTNAME}`);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pub-key");

    expect(() => createBrowserClient()).toThrow(
      /Vercel Preview cannot connect to the production Supabase project/,
    );
    expect(createSupabaseBrowserClient).not.toHaveBeenCalled();
  });

  it("refuses to create a browser client in offline local development mode even if Supabase env vars exist", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SAT12_OFFLINE_LOCAL_DEV", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `https://${PRODUCTION_SUPABASE_HOSTNAME}`);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pub-key");

    expect(() => createBrowserClient()).toThrow(
      /Supabase browser client creation is disabled in offline local development mode/,
    );
    expect(createSupabaseBrowserClient).not.toHaveBeenCalled();
  });

  it("creates a browser client for a staging Supabase project in Vercel Preview", () => {
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "preview");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://stagingprojectrefabcd.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "staging-pub-key");

    expect(createBrowserClient()).toEqual({
      url: "https://stagingprojectrefabcd.supabase.co",
      key: "staging-pub-key",
    });
    expect(createSupabaseBrowserClient).toHaveBeenCalledWith(
      "https://stagingprojectrefabcd.supabase.co",
      "staging-pub-key",
    );
  });
});
