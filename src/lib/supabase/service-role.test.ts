import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  createEnquiryServiceClient,
  getServiceRoleKey,
} from "./service-role";

describe("service-role client factory", () => {
  it("enforces the server-only boundary via directive on line 1", async () => {
    const filePath = path.resolve("src/lib/supabase/service-role.ts");
    const contents = await readFile(filePath, "utf8");
    const firstLine = contents.split("\n")[0].trim();
    expect(firstLine).toBe('import "server-only";');
  });

  it("throws a descriptive error when SUPABASE_SERVICE_ROLE_KEY is absent", () => {
    expect(() => getServiceRoleKey({})).toThrow("SUPABASE_SERVICE_ROLE_KEY is required.");
  });

  it("extracts SUPABASE_SERVICE_ROLE_KEY when provided in environment", () => {
    const key = getServiceRoleKey({
      SUPABASE_SERVICE_ROLE_KEY: "test-secret-service-key",
    });
    expect(key).toBe("test-secret-service-key");
  });

  it("creates a client with session persistence disabled and service key configured", () => {
    const client = createEnquiryServiceClient({
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
    });

    expect(client).toBeDefined();
    expect(typeof client.rpc).toBe("function");

    // Verify client internal auth configuration
    const authInternal = (client as unknown as { auth?: { autoRefreshToken?: boolean; persistSession?: boolean } }).auth;
    expect(authInternal?.autoRefreshToken).toBe(false);
    expect(authInternal?.persistSession).toBe(false);

    // Verify configured keys
    const rawClient = client as unknown as { supabaseUrl?: string; supabaseKey?: string };
    expect(rawClient.supabaseUrl).toBe("https://example.supabase.co");
    expect(rawClient.supabaseKey).toBe("test-service-role-key");
  });

  it("fails if NEXT_PUBLIC_SUPABASE_URL is missing even when service key is present", () => {
    expect(() =>
      createEnquiryServiceClient({
        SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      }),
    ).toThrow("NEXT_PUBLIC_SUPABASE_URL is required.");
  });
});
