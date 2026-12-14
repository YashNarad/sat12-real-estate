"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";

import { addEnquiryNoteAction } from "@/app/actions/enquiries";
import type { EnquiryNoteRow } from "@/features/enquiries/notes";
import type { EnquiryResult } from "@/features/enquiries/service";

const initialState: EnquiryResult = { ok: false, code: "VALIDATION", message: "" };

export function EnquiryNotesForm({
  enquiryId,
  notes,
}: {
  enquiryId: string;
  notes: EnquiryNoteRow[];
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(addEnquiryNoteAction, initialState);

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      router.refresh();
    }
  }, [router, state.ok]);

  const noteError = state.fieldErrors?.note?.[0];

  return (
    <div className="mt-5 border-t border-zinc-200 pt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
        Private follow-up notes (internal only)
      </h3>

      {notes.length > 0 ? (
        <ul aria-label="Follow-up notes history" className="mt-3 grid gap-2">
          {notes.map((item) => (
            <li
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700"
              key={item.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                <span className="font-semibold text-zinc-700">
                  {item.author?.full_name || "Assigned team"}
                </span>
                <time dateTime={item.created_at}>
                  {new Date(item.created_at).toLocaleString("en-IN")}
                </time>
              </div>
              <p className="mt-1 whitespace-pre-wrap leading-5">{item.note}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-zinc-500">
          No internal follow-up notes recorded yet.
        </p>
      )}

      <form action={action} className="mt-3 grid gap-2" ref={formRef}>
        <input name="enquiryId" type="hidden" value={enquiryId} />
        <label className="grid gap-1 text-xs font-semibold text-zinc-600" htmlFor={`note-${enquiryId}`}>
          Add internal follow-up note
          <textarea
            aria-describedby={noteError ? `note-error-${enquiryId}` : undefined}
            aria-invalid={Boolean(noteError)}
            className="min-h-20 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-normal text-zinc-900 placeholder-zinc-400 focus:border-[var(--sat-red)] focus:outline-none disabled:opacity-60"
            disabled={pending}
            id={`note-${enquiryId}`}
            maxLength={2000}
            minLength={2}
            name="note"
            placeholder="Record call outcome, site visit schedule, or next steps…"
            required
          />
        </label>
        {noteError ? (
          <p className="text-xs text-red-700" id={`note-error-${enquiryId}`}>
            {noteError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="min-h-9 rounded-lg border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={pending}
            type="submit"
          >
            {pending ? "Saving note…" : "Save follow-up note"}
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
        </div>
      </form>
    </div>
  );
}
