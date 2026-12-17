"use client";

import { Navigation } from "lucide-react";

interface NearMeMapControlProps {
  active: boolean;
  isLocating: boolean;
  onClick: () => void;
}

export function NearMeMapControl({ active, isLocating, onClick }: NearMeMapControlProps) {
  return (
    <button
      aria-label={isLocating ? "Locating near me" : "Near me"}
      aria-pressed={active}
      className={`grid size-11 place-items-center border-t border-zinc-200 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sat-red)] ${
        active
          ? "bg-red-50 text-[var(--sat-red)] hover:bg-red-100"
          : "bg-white text-[var(--sat-charcoal)] hover:bg-zinc-50"
      }`}
      disabled={isLocating}
      onClick={onClick}
      title="Near me"
      type="button"
    >
      <Navigation aria-hidden className={isLocating ? "animate-pulse" : ""} size={18} />
    </button>
  );
}
