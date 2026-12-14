"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { ActionState } from "@/types/managed-property";

const initialState: ActionState = { ok: false, code: "VALIDATION", message: "" };
const DEFAULT_CONFIRM_MESSAGE =
  "Are you sure you want to delete this draft revision? The currently published listing will remain active.";

export function DeleteDraftButton({
  revisionId,
  action,
  confirmMessage = DEFAULT_CONFIRM_MESSAGE,
}: {
  revisionId: string;
  action: (state: ActionState) => Promise<ActionState>;
  confirmMessage?: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<ActionState>(initialState);
  const [isPending, startTransition] = useTransition();
  const inFlightRef = useRef(false);

  function handleClick() {
    if (inFlightRef.current || isPending || state.ok) return;

    const confirmed = window.confirm(confirmMessage);
    if (!confirmed) return;

    inFlightRef.current = true;
    startTransition(async () => {
      try {
        const result = await action(state);
        setState(result);
        if (result.ok) {
          router.refresh();
        }
      } catch {
        setState({
          ok: false,
          code: "RETRYABLE",
          message: "We could not delete the draft right now. Please try again.",
        });
      } finally {
        inFlightRef.current = false;
      }
    });
  }

  return (
    <div>
      <button
        aria-label="Delete this draft revision"
        className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        data-revision-id={revisionId}
        disabled={isPending || state.ok}
        onClick={handleClick}
        type="button"
      >
        {isPending ? "Deleting…" : state.ok ? "Deleted" : "Delete draft"}
      </button>
      {state.ok ? (
        <p className="mt-1 text-xs text-emerald-700" role="status">
          {state.message || "Draft deleted."}
        </p>
      ) : state.message ? (
        <p className="mt-1 text-xs text-red-700" role="alert">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
