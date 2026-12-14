"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";

import { setEnquirySpamAction } from "@/app/actions/enquiries";
import type { EnquiryResult } from "@/features/enquiries/service";

const initialState: EnquiryResult = {
  ok: false,
  code: "VALIDATION",
  message: "",
};

export function AdminEnquirySpamControl({
  enquiryId,
  isSpam,
}: {
  enquiryId: string;
  isSpam: boolean;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(setEnquirySpamAction, initialState);

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [router, state.ok]);

  const nextSpam = !isSpam;

  return (
    <form action={formAction} className="inline-flex flex-col items-end gap-1">
      <input name="enquiryId" type="hidden" value={enquiryId} />
      <input name="isSpam" type="hidden" value={nextSpam ? "true" : "false"} />
      <button
        className={
          nextSpam
            ? "inline-flex min-h-9 items-center rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
            : "inline-flex min-h-9 items-center rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
        }
        disabled={pending}
        type="submit"
      >
        {pending
          ? nextSpam
            ? "Marking spam…"
            : "Unmarking…"
          : nextSpam
            ? "Mark as spam"
            : "Unmark spam"}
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
