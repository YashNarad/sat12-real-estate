"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";

import {
  moderateListing,
  type ListingModerationActionState,
} from "@/app/actions/moderation";

const initialState: ListingModerationActionState = { ok: false, message: "" };

export function AdminListingArchiveControl({
  intent,
  propertyId,
  revisionId,
}: {
  intent: "archive" | "restore";
  propertyId: string;
  revisionId: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(moderateListing, initialState);

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [router, state.ok]);

  const isRestore = intent === "restore";
  const idleLabel = isRestore ? "Restore property" : "Archive property";
  const pendingLabel = isRestore ? "Restoring…" : "Archiving…";
  const doneLabel = isRestore ? "Restored" : "Archived";

  return (
    <form action={formAction} className="inline-flex flex-col items-start gap-1">
      <input name="intent" type="hidden" value={intent} />
      <input name="propertyId" type="hidden" value={propertyId} />
      <input name="revisionId" type="hidden" value={revisionId} />
      <button
        className={
          isRestore
            ? "inline-flex min-h-11 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
            : "inline-flex min-h-11 items-center rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
        }
        disabled={pending || state.ok}
        type="submit"
      >
        {pending ? pendingLabel : state.ok ? doneLabel : idleLabel}
      </button>
      {state.message ? (
        <p
          aria-live="polite"
          className={`text-xs ${state.ok ? "text-emerald-700" : "text-red-700"}`}
          role={state.ok ? "status" : "alert"}
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
