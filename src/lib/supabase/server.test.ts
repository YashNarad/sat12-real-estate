import { afterEach, describe, expect, it, vi } from "vitest";

const { createSupabaseServerClient, cookies } = vi.hoisted(() => ({
  createSupabaseServerClient: vi.fn((url: string, key: string) => ({ url, key })),
  cookies: vi.fn(async () => ({
    getAll: () => [],
    set: vi.fn(),
  })),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: createSupabaseServerClient,
}));

import { PRODUCTION_SUPABASE_HOSTNAME } from "./config";
import { createServerClient } from "./server";

describe("createServerClient", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    createSupabaseServerClient.mockClear();
    cookies.mockClear();
  });

  it("refuses to create a Supabase server client in offline local development mode even if Supabase env vars exist", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SAT12_OFFLINE_LOCAL_DEV", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `https://${PRODUCTION_SUPABASE_HOSTNAME}`);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pub-key");

    await expect(createServerClient()).rejects.toThrow(
      /Supabase server client creation is disabled in offline local development mode/,
    );
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
    expect(cookies).not.toHaveBeenCalled();
  });

  it("creates a Supabase server client normally when offline mode is disabled", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://stagingprojectrefabcd.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "staging-pub-key");

    await expect(createServerClient()).resolves.toEqual({
      url: "https://stagingprojectrefabcd.supabase.co",
      key: "staging-pub-key",
    });
    expect(createSupabaseServerClient).toHaveBeenCalledTimes(1);
  });
});
