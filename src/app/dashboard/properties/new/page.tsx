import Link from "next/link";
import { createDraft } from "@/app/actions/properties";
import { PropertyEditor } from "@/components/dashboard/PropertyEditor";
import { OfflinePortalNotice } from "@/components/management/OfflinePortalNotice";
import { requireRole } from "@/features/auth/authorization";
import { isOfflineLocalDev } from "@/lib/supabase/config";
import { createServerClient } from "@/lib/supabase/server";

export default async function NewPropertyPage() {
  if (isOfflineLocalDev()) return <OfflinePortalNotice area="Creating property drafts" />;
  let defaultContactName = "";
  let defaultContactPhone = "";
  try {
    const client = await createServerClient();
    const principal = await requireRole(["owner_agent"], { client });
    const { data } = await client
      .from("profiles")
      .select("full_name, phone")
      .eq("id", principal.id)
      .maybeSingle();
    defaultContactName = data?.full_name?.trim() ?? "";
    defaultContactPhone = data?.phone?.trim() ?? "";
  } catch {
    // Keep empty defaults if profile prefill cannot be loaded.
  }

  const missingProfileContact = !defaultContactName || !defaultContactPhone;

  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      <Link className="text-sm font-semibold text-[var(--sat-red)]" href="/dashboard/properties">
        ← My properties
      </Link>
      <section className="mt-5 rounded-2xl border border-[var(--sat-border)] bg-white p-6 sm:p-8">
        <h1 className="text-2xl font-bold">Create a property draft</h1>
        <p className="mt-2 mb-6 text-sm text-zinc-600">
          Your listing stays private until SAT12 reviews and publishes it.
        </p>
        {missingProfileContact && (
          <div
            className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            role="status"
          >
            <p className="font-medium">
              Complete your saved profile contact details to prefill future listings automatically.
            </p>
            <Link
              className="mt-1 inline-block text-xs font-semibold text-[var(--sat-red)] underline"
              href="/account"
            >
              Update Contact Name and Phone in Account settings →
            </Link>
          </div>
        )}
        <PropertyEditor
          action={createDraft}
          defaultContactName={defaultContactName}
          defaultContactPhone={defaultContactPhone}
        />
      </section>
    </main>
  );
}
