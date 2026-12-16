"use client";

import { useActionState } from "react";

import { runEnquiryRuntimeDiagnosticAction } from "@/app/actions/enquiries";
import type { EnquiryRuntimeDiagnosticResult } from "@/features/enquiries/runtime-diagnostic";

const initialState: EnquiryRuntimeDiagnosticResult = {
  ok: false,
  code: "IDLE",
  gates: "OFF",
  hmac: "SKIPPED",
  upstash: "SKIPPED",
  message: "",
};

export function AdminEnquiryRuntimeDiagnostic() {
  const [state, formAction, pending] = useActionState(
    runEnquiryRuntimeDiagnosticAction,
    initialState,
  );

  return (
    <section
      aria-label="Enquiry runtime diagnostic"
      className="mt-6 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-zinc-900">
            Production runtime diagnostic
          </h2>
          <p className="mt-1 text-xs text-zinc-600">
            Read-only check for HMAC key format and Upstash PING while enquiries remain disabled.
          </p>
        </div>

        <form action={formAction}>
          <button
            className="inline-flex min-h-10 items-center rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={pending}
            type="submit"
          >
            {pending ? "Checking runtime…" : "Run runtime diagnostic"}
          </button>
        </form>
      </div>

      {state.code !== "IDLE" ? (
        <div
          aria-live="polite"
          className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs"
          role={state.ok ? "status" : "alert"}
        >
          <dl className="flex flex-wrap gap-6 font-mono text-zinc-800">
            <div>
              <dt className="text-[11px] uppercase text-zinc-500">gates</dt>
              <dd className="font-bold">{state.gates}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase text-zinc-500">hmac</dt>
              <dd className="font-bold">{state.hmac}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase text-zinc-500">upstash</dt>
              <dd className="font-bold">{state.upstash}</dd>
            </div>
          </dl>
          {state.message ? (
            <p className="mt-2 text-zinc-700">{state.message}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
