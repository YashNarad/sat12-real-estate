import { requireAal2Admin } from "@/features/auth/authorization";
import { createServerClient } from "@/lib/supabase/server";

export interface RetentionQueueCandidate {
  id: string;
  storage_path: string;
  property_id: string;
  revision_id: string;
  eligible_at: string;
}

interface RetentionRpcClient {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

interface RetentionStorageClient {
  remove(paths: string[]): Promise<{ error: unknown }>;
}

export interface RetentionCleanupSummary {
  ok: boolean;
  code?: "FORBIDDEN" | "RETRYABLE";
  message: string;
  processed: number;
  deleted: number;
  failed: number;
}

export interface RetentionQueueSummary {
  status: "ready" | "migration_pending" | "error";
  eligibleCount: number;
  waitingCount: number;
  retryableCount: number;
  message?: string;
}

interface RetentionCountQuery
  extends PromiseLike<{ count: number | null; error: { code?: string; message?: string } | null }> {
  is(column: string, value: null): RetentionCountQuery;
  not(column: string, operator: string, value: null): RetentionCountQuery;
  lte(column: string, value: string): RetentionCountQuery;
  gt(column: string, value: string): RetentionCountQuery;
}

interface RetentionQueueReadClient {
  from(table: "storage_cleanup_queue"): {
    select(columns: string, options: { count: "exact"; head: true }): RetentionCountQuery;
  };
}

function isMigrationUnavailableError(error: { code?: string } | null) {
  return error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "PGRST202";
}

export async function getRetentionQueueSummary(
  options: { client?: unknown; now?: Date } = {},
): Promise<RetentionQueueSummary> {
  const client = (options.client ?? (await createServerClient())) as RetentionQueueReadClient;
  await requireAal2Admin({ client });

  const nowIso = (options.now ?? new Date()).toISOString();

  const [eligibleRes, waitingRes, retryableRes] = await Promise.all([
    client
      .from("storage_cleanup_queue")
      .select("id", { count: "exact", head: true })
      .is("cleaned_at", null)
      .lte("eligible_at", nowIso)
      .is("last_error", null),
    client
      .from("storage_cleanup_queue")
      .select("id", { count: "exact", head: true })
      .is("cleaned_at", null)
      .gt("eligible_at", nowIso),
    client
      .from("storage_cleanup_queue")
      .select("id", { count: "exact", head: true })
      .is("cleaned_at", null)
      .not("last_error", "is", null),
  ]);

  const firstError = eligibleRes.error ?? waitingRes.error ?? retryableRes.error;
  if (firstError) {
    if (isMigrationUnavailableError(firstError)) {
      return {
        status: "migration_pending",
        eligibleCount: 0,
        waitingCount: 0,
        retryableCount: 0,
        message:
          "Retention queue visibility will become available after the pending Stage 1E retention migration is applied.",
      };
    }

    return {
      status: "error",
      eligibleCount: 0,
      waitingCount: 0,
      retryableCount: 0,
      message: "Retention queue counts could not be loaded safely.",
    };
  }

  return {
    status: "ready",
    eligibleCount: eligibleRes.count ?? 0,
    waitingCount: waitingRes.count ?? 0,
    retryableCount: retryableRes.count ?? 0,
  };
}

export async function runEligibleStorageCleanup(input: {
  client: RetentionRpcClient;
  storage: RetentionStorageClient;
  limit?: number;
}): Promise<RetentionCleanupSummary> {
  const listed = await input.client.rpc("list_eligible_storage_cleanup", {
    p_limit: input.limit ?? 50,
  });

  if (listed.error) {
    if (listed.error.code === "42501") {
      return {
        ok: false,
        code: "FORBIDDEN",
        message: "AAL2 administrator access is required to clean up expired Storage objects.",
        processed: 0,
        deleted: 0,
        failed: 0,
      };
    }

    return {
      ok: false,
      code: "RETRYABLE",
      message:
        listed.error.code === "PGRST202"
          ? "Storage retention cleanup requires applying the pending retention migration first."
          : "Could not load eligible orphaned Storage objects.",
      processed: 0,
      deleted: 0,
      failed: 0,
    };
  }

  const candidates = (Array.isArray(listed.data) ? listed.data : []) as RetentionQueueCandidate[];
  if (!candidates.length) {
    return {
      ok: true,
      message: "No expired orphaned Storage objects are awaiting cleanup.",
      processed: 0,
      deleted: 0,
      failed: 0,
    };
  }

  let deleted = 0;
  let failed = 0;

  for (const item of candidates) {
    const removed = await input.storage.remove([item.storage_path]);
    const succeeded = !removed.error;
    const finalized = await input.client.rpc("complete_storage_cleanup", {
      p_queue_id: item.id,
      p_succeeded: succeeded,
      p_error: succeeded ? null : "STORAGE_DELETE_FAILED",
    });
    if (succeeded && !finalized.error) {
      deleted += 1;
    } else {
      failed += 1;
    }
  }

  return {
    ok: failed === 0,
    ...(failed > 0 ? { code: "RETRYABLE" as const } : {}),
    message:
      failed === 0
        ? `Cleaned ${deleted} expired orphaned Storage object(s).`
        : `Cleaned ${deleted} object(s); ${failed} object(s) kept queued for retry.`,
    processed: candidates.length,
    deleted,
    failed,
  };
}
