"use server";

import { AuthorizationError, requireAal2Admin } from "@/features/auth/authorization";
import {
  runEligibleStorageCleanup,
  type RetentionCleanupSummary,
} from "@/features/properties/retention-cleanup";
import { PROPERTY_IMAGE_BUCKET } from "@/features/property-images/storage";
import { isOfflineLocalDev } from "@/lib/supabase/config";
import { createServerClient } from "@/lib/supabase/server";

export async function runOrphanStorageCleanupAction(
  limit = 50,
): Promise<RetentionCleanupSummary> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message:
        "Storage retention cleanup requires an isolated test environment and is disabled in offline mode.",
      processed: 0,
      deleted: 0,
      failed: 0,
    };
  }

  const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 100) : 50;

  try {
    const client = await createServerClient();
    await requireAal2Admin({ client });
    return await runEligibleStorageCleanup({
      client: client as unknown as Parameters<typeof runEligibleStorageCleanup>[0]["client"],
      storage: client.storage.from(PROPERTY_IMAGE_BUCKET),
      limit: safeLimit,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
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
      message: "Storage retention cleanup could not be completed.",
      processed: 0,
      deleted: 0,
      failed: 0,
    };
  }
}
