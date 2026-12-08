import Link from "next/link";

export function OfflinePortalNotice({ area }: { area: string }) {
  return (
    <main className="grid min-h-[70vh] place-items-center bg-[var(--sat-canvas)] px-5 py-10">
      <section
        aria-label="Offline development notice"
        className="w-full max-w-xl rounded-2xl border border-[var(--sat-border)] bg-white p-8 shadow-sm"
        role="status"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sat-red)]">
          Offline Local Development Mode
        </p>
        <h1 className="mt-2 text-2xl font-bold text-[var(--sat-charcoal)]">
          {area} requires an isolated test environment
        </h1>
        <p className="mt-3 text-sm leading-6 text-zinc-600">
          SAT12 is running with <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">SAT12_OFFLINE_LOCAL_DEV=true</code>.
          Real Supabase authentication, database queries, storage uploads, and administrative actions are
          intentionally disabled so no production data can be read or modified.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            className="inline-flex min-h-11 items-center rounded-lg bg-[var(--sat-red)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--sat-red-dark)]"
            href="/"
          >
            Browse local demo listings
          </Link>
        </div>
      </section>
    </main>
  );
}
