import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthorizationError } from "@/features/auth/authorization";

const harness = vi.hoisted(() => ({
  authError: null as Error | null,
  rpc: vi.fn(async (): Promise<{ data: unknown; error: { code?: string; message?: string } | null }> => ({
    data: [],
    error: null,
  })),
  remove: vi.fn(async () => ({ error: null })),
}));

vi.mock("@/features/auth/authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/authorization")>();
  return {
    ...actual,
    requireAal2Admin: vi.fn(async () => {
      if (harness.authError) throw harness.authError;
      return { id: "admin-1", role: "admin", aal: "aal2" };
    }),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    rpc: harness.rpc,
    storage: {
      from: () => ({
        remove: harness.remove,
      }),
    },
  })),
}));

import { runOrphanStorageCleanupAction } from "./retention";

describe("runOrphanStorageCleanupAction", () => {
  beforeEach(() => {
    harness.authError = null;
    harness.rpc.mockReset();
    harness.rpc.mockResolvedValue({ data: [], error: null });
    harness.remove.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed in offline local development mode", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SAT12_OFFLINE_LOCAL_DEV", "true");

    const result = await runOrphanStorageCleanupAction();

    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("rejects non-admin and AAL1 callers before querying cleanup candidates", async () => {
    for (const code of ["AUTH_REQUIRED", "ROLE_REQUIRED", "MFA_REQUIRED"] as const) {
      harness.authError = new AuthorizationError(code);
      const result = await runOrphanStorageCleanupAction();
      expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
      expect(harness.rpc).not.toHaveBeenCalled();
      expect(harness.remove).not.toHaveBeenCalled();
    }
  });

  it("runs eligible cleanup through the AAL2 caller client", async () => {
    const result = await runOrphanStorageCleanupAction(10);

    expect(result).toEqual({
      ok: true,
      message: "No expired orphaned Storage objects are awaiting cleanup.",
      processed: 0,
      deleted: 0,
      failed: 0,
    });
    expect(harness.rpc).toHaveBeenCalledWith("list_eligible_storage_cleanup", { p_limit: 10 });
  });

  it("clamps cleanup batch limits and surfaces a clear message when the retention migration is pending", async () => {
    harness.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    });

    const result = await runOrphanStorageCleanupAction(999);

    expect(harness.rpc).toHaveBeenCalledWith("list_eligible_storage_cleanup", { p_limit: 100 });
    expect(result).toEqual({
      ok: false,
      code: "RETRYABLE",
      message: "Storage retention cleanup requires applying the pending retention migration first.",
      processed: 0,
      deleted: 0,
      failed: 0,
    });
  });
});
