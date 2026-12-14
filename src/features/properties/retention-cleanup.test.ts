import { describe, expect, it, vi } from "vitest";

import { AuthorizationError } from "@/features/auth/authorization";
import {
  getRetentionQueueSummary,
  runEligibleStorageCleanup,
} from "./retention-cleanup";

const authHarness = vi.hoisted(() => ({
  authError: null as Error | null,
}));

vi.mock("@/features/auth/authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/authorization")>();
  return {
    ...actual,
    requireAdmin: vi.fn(async () => {
      if (authHarness.authError) throw authHarness.authError;
      return { id: "admin-1", role: "admin", aal: "aal1" };
    }),
    requireAal2Admin: vi.fn(async () => {
      if (authHarness.authError) throw authHarness.authError;
      return { id: "admin-1", role: "admin", aal: "aal2" };
    }),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({})),
}));

describe("storage orphan retention cleanup service", () => {
  it("returns cleanly when no expired orphaned Storage objects are queued", async () => {
    const client = {
      rpc: vi.fn(async () => ({ data: [], error: null })),
    };
    const storage = {
      remove: vi.fn(async () => ({ error: null })),
    };

    const summary = await runEligibleStorageCleanup({ client, storage });

    expect(summary).toEqual({
      ok: true,
      message: "No expired orphaned Storage objects are awaiting cleanup.",
      processed: 0,
      deleted: 0,
      failed: 0,
    });
    expect(client.rpc).toHaveBeenCalledWith("list_eligible_storage_cleanup", { p_limit: 50 });
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("removes eligible objects via Storage RLS and finalizes cleanup audit rows", async () => {
    const client = {
      rpc: vi.fn(async (name: string) => {
        if (name === "list_eligible_storage_cleanup") {
          return {
            data: [
              {
                id: "queue-1",
                storage_path: "owner/prop/rev/img-1.webp",
                property_id: "prop",
                revision_id: "rev",
                eligible_at: "2026-10-01T00:00:00Z",
              },
            ],
            error: null,
          };
        }
        return { data: { id: "queue-1", cleaned_at: "2026-12-08T00:00:00Z" }, error: null };
      }),
    };
    const storage = {
      remove: vi.fn(async () => ({ error: null })),
    };

    const summary = await runEligibleStorageCleanup({ client, storage, limit: 25 });

    expect(client.rpc).toHaveBeenNthCalledWith(1, "list_eligible_storage_cleanup", { p_limit: 25 });
    expect(storage.remove).toHaveBeenCalledWith(["owner/prop/rev/img-1.webp"]);
    expect(client.rpc).toHaveBeenNthCalledWith(2, "complete_storage_cleanup", {
      p_queue_id: "queue-1",
      p_succeeded: true,
      p_error: null,
    });
    expect(summary).toEqual({
      ok: true,
      message: "Cleaned 1 expired orphaned Storage object(s).",
      processed: 1,
      deleted: 1,
      failed: 0,
    });
  });

  it("keeps failed Storage deletions queued for retry instead of marking them cleaned", async () => {
    const client = {
      rpc: vi.fn(async (name: string) => {
        if (name === "list_eligible_storage_cleanup") {
          return {
            data: [
              {
                id: "queue-1",
                storage_path: "owner/prop/rev/img-1.webp",
                property_id: "prop",
                revision_id: "rev",
                eligible_at: "2026-10-01T00:00:00Z",
              },
              {
                id: "queue-2",
                storage_path: "owner/prop/rev/img-2.webp",
                property_id: "prop",
                revision_id: "rev",
                eligible_at: "2026-10-01T00:00:00Z",
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      }),
    };
    const storage = {
      remove: vi
        .fn()
        .mockResolvedValueOnce({ error: { message: "Storage busy" } })
        .mockResolvedValueOnce({ error: null }),
    };

    const summary = await runEligibleStorageCleanup({ client, storage });

    expect(client.rpc).toHaveBeenCalledWith("complete_storage_cleanup", {
      p_queue_id: "queue-1",
      p_succeeded: false,
      p_error: "STORAGE_DELETE_FAILED",
    });
    expect(client.rpc).toHaveBeenCalledWith("complete_storage_cleanup", {
      p_queue_id: "queue-2",
      p_succeeded: true,
      p_error: null,
    });
    expect(summary).toEqual({
      ok: false,
      code: "RETRYABLE",
      message: "Cleaned 1 object(s); 1 object(s) kept queued for retry.",
      processed: 2,
      deleted: 1,
      failed: 1,
    });
  });

  it("fails closed when the caller lacks AAL2 admin privileges", async () => {
    const client = {
      rpc: vi.fn(async () => ({
        data: null,
        error: { code: "42501", message: "SAT12_AAL2_ADMIN_REQUIRED" },
      })),
    };
    const storage = {
      remove: vi.fn(async () => ({ error: null })),
    };

    const summary = await runEligibleStorageCleanup({ client, storage });

    expect(summary).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(storage.remove).not.toHaveBeenCalled();
  });

  describe("getRetentionQueueSummary", () => {
    function createCountClient(
      results: Array<{ count: number | null; error: { code?: string; message?: string } | null }>,
    ) {
      let index = 0;
      const selectCalls: Array<{ columns: string; options: unknown; filters: unknown[][] }> = [];

      const client = {
        from: vi.fn(() => ({
          select: (columns: string, options: unknown) => {
            const filters: unknown[][] = [];
            const callRecord = { columns, options, filters };
            selectCalls.push(callRecord);
            const result = results[index++] ?? { count: 0, error: null };
            const builder = {
              is: (...args: unknown[]) => {
                filters.push(["is", ...args]);
                return builder;
              },
              not: (...args: unknown[]) => {
                filters.push(["not", ...args]);
                return builder;
              },
              lte: (...args: unknown[]) => {
                filters.push(["lte", ...args]);
                return builder;
              },
              gt: (...args: unknown[]) => {
                filters.push(["gt", ...args]);
                return builder;
              },
              then: (resolve: (value: typeof result) => unknown) => Promise.resolve(resolve(result)),
            };
            return builder;
          },
        })),
      };

      return { client, selectCalls };
    }

    it("requires admin authorization and rejects unauthenticated or non-admin callers", async () => {
      const { client } = createCountClient([]);
      authHarness.authError = new AuthorizationError("AUTH_REQUIRED");

      await expect(getRetentionQueueSummary({ client })).rejects.toMatchObject({
        code: "AUTH_REQUIRED",
      });
      expect(client.from).not.toHaveBeenCalled();

      authHarness.authError = new AuthorizationError("ROLE_REQUIRED");
      await expect(getRetentionQueueSummary({ client })).rejects.toMatchObject({
        code: "ROLE_REQUIRED",
      });
      authHarness.authError = null;
    });

    it("uses head-only count queries to classify eligible, waiting, and retryable items without returning paths or IDs", async () => {
      const fixedNow = new Date("2026-12-09T15:00:00.000Z");
      const { client, selectCalls } = createCountClient([
        { count: 4, error: null },
        { count: 11, error: null },
        { count: 2, error: null },
      ]);

      const summary = await getRetentionQueueSummary({ client, now: fixedNow });

      expect(summary).toEqual({
        status: "ready",
        eligibleCount: 4,
        waitingCount: 11,
        retryableCount: 2,
      });
      expect(selectCalls).toHaveLength(3);
      for (const call of selectCalls) {
        expect(call.columns).toBe("id");
        expect(call.options).toEqual({ count: "exact", head: true });
      }
      expect(selectCalls[0]?.filters).toEqual([
        ["is", "cleaned_at", null],
        ["lte", "eligible_at", "2026-12-09T15:00:00.000Z"],
        ["is", "last_error", null],
      ]);
      expect(selectCalls[1]?.filters).toEqual([
        ["is", "cleaned_at", null],
        ["gt", "eligible_at", "2026-12-09T15:00:00.000Z"],
      ]);
      expect(selectCalls[2]?.filters).toEqual([
        ["is", "cleaned_at", null],
        ["not", "last_error", "is", null],
      ]);
    });

    it("returns a calm migration_pending fallback when Stage 1E table or schema cache is unavailable", async () => {
      for (const code of ["42P01", "PGRST205", "PGRST202"]) {
        const { client } = createCountClient([
          { count: null, error: { code, message: "missing storage_cleanup_queue" } },
          { count: null, error: null },
          { count: null, error: null },
        ]);

        const summary = await getRetentionQueueSummary({ client });
        expect(summary).toEqual({
          status: "migration_pending",
          eligibleCount: 0,
          waitingCount: 0,
          retryableCount: 0,
          message:
            "Retention queue visibility will become available after the pending Stage 1E retention migration is applied.",
        });
      }
    });

    it("returns a safe error summary without leaking DB internals on unexpected failures", async () => {
      const { client } = createCountClient([
        { count: null, error: { code: "XX000", message: "internal SQL path owner/prop/rev.jpg" } },
        { count: 0, error: null },
        { count: 0, error: null },
      ]);

      const summary = await getRetentionQueueSummary({ client });
      expect(summary).toEqual({
        status: "error",
        eligibleCount: 0,
        waitingCount: 0,
        retryableCount: 0,
        message: "Retention queue counts could not be loaded safely.",
      });
      expect(JSON.stringify(summary)).not.toContain("owner/prop");
      expect(JSON.stringify(summary)).not.toContain("internal SQL");
    });
  });
});
