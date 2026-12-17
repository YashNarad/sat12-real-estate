"use client";

import { useActionState } from "react";
import type { ActionState } from "@/types/managed-property";

const initialState: ActionState = { ok: false, code: "VALIDATION", message: "" };

interface ProfileContactFormProps {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  defaultFullName: string;
  defaultPhone: string;
}

export function ProfileContactForm({
  action,
  defaultFullName,
  defaultPhone,
}: ProfileContactFormProps) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const fullNameError = state.ok ? undefined : state.fieldErrors?.fullName?.[0];
  const phoneError = state.ok ? undefined : state.fieldErrors?.phone?.[0];

  return (
    <form action={formAction} className="mt-6 grid gap-4 border-t border-zinc-100 pt-6" noValidate>
      <div>
        <h2 className="text-base font-semibold text-zinc-900">Default listing contact details</h2>
        <p className="mt-1 text-xs text-zinc-600">
          Saved once in your profile to prefill Add Property and Edit Property forms. You can still
          override these per listing.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold text-zinc-800">
          Contact Name
          <input
            aria-describedby={fullNameError ? "profile-fullName-error" : undefined}
            aria-invalid={Boolean(fullNameError)}
            className="mt-2 h-11 w-full rounded-lg border border-[var(--sat-border)] px-3.5 font-normal text-zinc-900"
            defaultValue={defaultFullName}
            name="fullName"
            placeholder="e.g. Asha Deshmukh"
            required
            type="text"
          />
          {fullNameError && (
            <span className="mt-1 block text-xs font-normal text-red-700" id="profile-fullName-error">
              {fullNameError}
            </span>
          )}
        </label>

        <label className="text-sm font-semibold text-zinc-800">
          Contact Phone (Indian mobile)
          <input
            aria-describedby={phoneError ? "profile-phone-error" : undefined}
            aria-invalid={Boolean(phoneError)}
            className="mt-2 h-11 w-full rounded-lg border border-[var(--sat-border)] px-3.5 font-normal text-zinc-900"
            defaultValue={defaultPhone}
            name="phone"
            placeholder="e.g. 9876543210 or +91 98765 43210"
            required
            type="tel"
          />
          {phoneError && (
            <span className="mt-1 block text-xs font-normal text-red-700" id="profile-phone-error">
              {phoneError}
            </span>
          )}
        </label>
      </div>

      {state.message && (
        <p
          aria-live="polite"
          className={`text-xs font-medium ${state.ok ? "text-emerald-700" : "text-red-700"}`}
          role="status"
        >
          {state.message}
        </p>
      )}

      <div>
        <button
          className="h-11 rounded-lg bg-[var(--sat-red)] px-5 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving…" : "Save contact details"}
        </button>
      </div>
    </form>
  );
}
