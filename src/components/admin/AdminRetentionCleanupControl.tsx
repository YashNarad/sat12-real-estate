"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { runOrphanStorageCleanupAction } from "@/app/actions/retention";
import type {
  RetentionCleanupSummary,
  RetentionQueueSummary,
} from "@/features/properties/retention-cleanup";

export function AdminRetentionCleanupControl({
  summary,
}: {
  summary?: RetentionQueueSummary;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<RetentionCleanupSummary | null>(null);
  const inFlightRef = useRef(false);

  function handleRunCleanup() {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsRunning(true);
    setResult(null);

    startTransition(async () => {
      try {
        const nextResult = await runOrphanStorageCleanupAction();
        setResult(nextResult);
        if (nextResult.ok) {
          router.refresh();
        }
      } catch {
        setResult({
          ok: false,
          code: "RETRYABLE",
          message: "Storage retention cleanup could not be completed.",
          processed: 0,
          deleted: 0,
          failed: 0,
        });
      } finally {
        inFlightRef.current = false;
        setIsRunning(false);
      }
    });
  }

  const busy = isRunning || isPending;

  return (
    <section
      aria-label="Image retention cleanup"
      className="mt-8 rounded-2xl border border-zinc-200 bg-white p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--sat-red)]">
            AAL2 Storage Retention
          </p>
          <h2 className="mt-1 text-xl font-bold">Orphaned image retention cleanup</h2>
          <p className="mt-2 text-sm leading-6 text-zinc-600">
            Removes orphaned Storage objects only after their 30-day retention period expires,
            skipping properties under legal hold and keeping failed items queued for audited retry.
          </p>
        </div>
        <button
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={busy}
          onClick={handleRunCleanup}
          type="button"
        >
          {busy ? "Cleaning up…" : "Run image retention cleanup"}
        </button>
      </div>

      {summary ? (
        summary.status === "ready" ? (
          <dl
            aria-label="Retention queue summary"
            className="mt-5 grid gap-3 border-t border-zinc-100 pt-4 sm:grid-cols-3"
          >
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3">
              <dt className="text-xs font-medium text-zinc-600">Eligible for cleanup</dt>
              <dd className="mt-1 text-2xl font-bold text-zinc-900">{summary.eligibleCount}</dd>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3">
              <dt className="text-xs font-medium text-zinc-600">Awaiting 30-day window</dt>
              <dd className="mt-1 text-2xl font-bold text-zinc-900">{summary.waitingCount}</dd>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3">
              <dt className="text-xs font-medium text-zinc-600">Failed / retryable</dt>
              <dd className="mt-1 text-2xl font-bold text-zinc-900">{summary.retryableCount}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
            {summary.message}
          </p>
        )
      ) : null}

      {busy ? (
        <p aria-live="polite" className="mt-4 text-sm text-zinc-600" role="status">
          Processing expired orphaned Storage objects…
        </p>
      ) : result ? (
        <p
          aria-live="polite"
          className={`mt-4 text-sm font-medium ${result.ok ? "text-emerald-700" : "text-red-700"}`}
          role={result.ok ? "status" : "alert"}
        >
          {result.message}
        </p>
      ) : null}
    </section>
  );
}
