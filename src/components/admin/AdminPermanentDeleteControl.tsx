"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import {
  permanentlyDeletePropertyAction,
  type PermanentDeleteActionState,
} from "@/app/actions/moderation";

export function AdminPermanentDeleteControl({
  propertyId,
  propertyTitle,
}: {
  propertyId: string;
  propertyTitle: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<PermanentDeleteActionState | null>(null);
  const inFlightRef = useRef(false);

  const busy = isPending || isSubmitting;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || result?.ok) return;

    const trimmedReason = reason.trim();
    if (!confirmed) {
      setResult({
        ok: false,
        code: "VALIDATION",
        message: "Confirm permanent removal before proceeding.",
      });
      return;
    }
    if (trimmedReason.length < 3) {
      setResult({
        ok: false,
        code: "VALIDATION",
        message: "Provide a deletion reason (at least 3 characters).",
      });
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    setResult(null);

    const formData = new FormData();
    formData.set("propertyId", propertyId);
    formData.set("reason", trimmedReason);
    formData.set("confirmed", "true");

    startTransition(async () => {
      try {
        const next = await permanentlyDeletePropertyAction(
          { ok: false, message: "" },
          formData,
        );
        setResult(next);
        if (next.ok) {
          router.refresh();
        }
      } catch {
        setResult({
          ok: false,
          code: "RETRYABLE",
          message: "Permanent property removal could not be completed.",
        });
      } finally {
        inFlightRef.current = false;
        setIsSubmitting(false);
      }
    });
  }

  if (result?.ok) {
    return (
      <p
        aria-live="polite"
        className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
        role="status"
      >
        {result.message}
      </p>
    );
  }

  return (
    <div className="mt-4 border-t border-zinc-100 pt-3">
      {!open ? (
        <button
          className="inline-flex min-h-9 items-center rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 transition-colors hover:bg-red-100"
          onClick={() => setOpen(true)}
          type="button"
        >
          Permanently remove property
        </button>
      ) : (
        <form
          className="grid gap-3 rounded-xl border border-red-200 bg-red-50/70 p-4"
          onSubmit={handleSubmit}
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-red-900">
              Permanent removal — {propertyTitle}
            </p>
            <p className="mt-1 text-xs leading-5 text-red-800">
              This action is irreversible and cannot be undone via Restore. Any enquiries,
              private notes, approvals, or audit records will be retained in restricted form, and
              associated images will be queued for 30-day retention cleanup.
            </p>
          </div>

          <label className="grid gap-1 text-xs font-semibold text-red-900" htmlFor={`delete-reason-${propertyId}`}>
            Deletion audit reason
            <textarea
              className="min-h-16 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-normal text-zinc-900 placeholder-zinc-400 focus:border-red-500 focus:outline-none disabled:opacity-60"
              disabled={busy}
              id={`delete-reason-${propertyId}`}
              maxLength={1000}
              minLength={3}
              name="reason"
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain why this property is being permanently removed…"
              required
              value={reason}
            />
          </label>

          <label className="flex items-start gap-2 text-xs text-red-900" htmlFor={`delete-confirm-${propertyId}`}>
            <input
              checked={confirmed}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-red-300 text-red-700"
              disabled={busy}
              id={`delete-confirm-${propertyId}`}
              name="confirmed"
              onChange={(event) => setConfirmed(event.target.checked)}
              type="checkbox"
            />
            <span>
              I confirm permanent removal of <strong>{propertyTitle}</strong> (<code>{propertyId}</code>).
            </span>
          </label>

          {result && !result.ok ? (
            <p
              aria-live="polite"
              className="text-xs font-medium text-red-800"
              role="alert"
            >
              {result.message}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex min-h-9 items-center rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={busy}
              type="submit"
            >
              {busy ? "Removing permanently…" : "Confirm permanent removal"}
            </button>
            <button
              className="inline-flex min-h-9 items-center rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-60"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setConfirmed(false);
                setReason("");
                setResult(null);
              }}
              type="button"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
