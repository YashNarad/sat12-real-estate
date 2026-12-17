"use client";

import { MessageCircle, Phone, UserCheck } from "lucide-react";
import { useRef, useState } from "react";
import { buildContactLinks, formatIndianMobileDisplay } from "@/features/properties/contact";

interface AgentContactCardProps {
  propertyId: string;
  contactName: string | null;
}

export function AgentContactCard({ propertyId, contactName }: AgentContactCardProps) {
  const [loading, setLoading] = useState(false);
  const [revealedPhone, setRevealedPhone] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function handleReveal() {
    if (inFlightRef.current || revealedPhone) return;
    inFlightRef.current = true;
    setLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/properties/${encodeURIComponent(propertyId)}/contact`, {
        method: "POST",
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        contactPhone?: string;
        message?: string;
      } | null;

      if (!response.ok || !payload?.ok || !payload.contactPhone) {
        setErrorMessage(payload?.message ?? "Contact number could not be loaded.");
        return;
      }

      const links = buildContactLinks(payload.contactPhone);
      if (!links) {
        setErrorMessage("Contact number could not be loaded.");
        return;
      }

      setRevealedPhone(payload.contactPhone);
    } catch {
      setErrorMessage("Contact number could not be loaded. Please try again.");
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  const links = revealedPhone ? buildContactLinks(revealedPhone) : null;
  const displayName = contactName?.trim() || "Verified Owner / Agent";

  return (
    <section
      aria-label="Agent contact"
      className="rounded-2xl border border-[var(--sat-border)] bg-white p-6 shadow-sm sm:p-8"
    >
      <div className="flex items-center gap-2.5 text-sm text-zinc-700">
        <UserCheck aria-hidden="true" className="shrink-0 text-[var(--sat-red)]" size={18} />
        <p>
          Listed by: <span className="font-semibold text-zinc-900">{displayName}</span>
        </p>
      </div>

      {!revealedPhone && (
        <button
          className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--sat-red)] px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
          disabled={loading}
          onClick={handleReveal}
          type="button"
        >
          <Phone aria-hidden="true" size={16} />
          {loading ? "Loading phone number…" : "Show Phone Number"}
        </button>
      )}

      {revealedPhone && links && (
        <div className="mt-4 space-y-3">
          <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-center text-lg font-bold tracking-wide text-zinc-900">
            {formatIndianMobileDisplay(revealedPhone)}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <a
              className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[var(--sat-red)] px-3 text-sm font-semibold text-white transition-colors hover:bg-red-700"
              href={links.telHref}
            >
              <Phone aria-hidden="true" size={16} />
              Call
            </a>
            <a
              className="flex h-11 items-center justify-center gap-2 rounded-lg border border-emerald-600 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
              href={links.whatsappHref}
              rel="noopener noreferrer"
              target="_blank"
            >
              <MessageCircle aria-hidden="true" size={16} />
              WhatsApp
            </a>
          </div>
        </div>
      )}

      {errorMessage && (
        <p aria-live="polite" className="mt-3 text-xs text-red-700" role="status">
          {errorMessage}
        </p>
      )}
    </section>
  );
}
