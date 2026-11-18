"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import type { ActionState } from "@/types/managed-property";

const initialState: ActionState = { ok: false, code: "VALIDATION", message: "" };

export function DeleteDraftButton({
  revisionId,
  action,
}: {
  revisionId: string;
  action: (state: ActionState) => Promise<ActionState>;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(action, initialState);
  const confirmedRef = useRef(false);

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [router, state.ok]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (confirmedRef.current) {
      // Already confirmed — let the action run.
      confirmedRef.current = false;
      return;
    }
    event.preventDefault();
    const ok = window.confirm(
      "Are you sure you want to delete this draft revision? The currently published listing will remain active.",
    );
    if (!ok) return;
    confirmedRef.current = true;
    // Re-submit programmatically so useActionState dispatches correctly.
    event.currentTarget.requestSubmit();
  }

  return (
    <form action={formAction} onSubmit={handleSubmit}>
      <input name="revisionId" type="hidden" value={revisionId} />
      <button
        aria-label="Delete this draft revision"
        className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={pending || state.ok}
        type="submit"
      >
        {pending ? "Deleting…" : state.ok ? "Deleted" : "Delete draft"}
      </button>
      {!state.ok && state.message ? (
        <p className="mt-1 text-xs text-red-700" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
