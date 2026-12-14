import Link from "next/link";
import { connection } from "next/server";

import { AdminListingArchiveControl } from "@/components/admin/AdminListingArchiveControl";
import { AdminPermanentDeleteControl } from "@/components/admin/AdminPermanentDeleteControl";
import { OfflinePortalNotice } from "@/components/management/OfflinePortalNotice";
import { requireAal2Admin } from "@/features/auth/authorization";
import {
  ADMIN_INVENTORY_TABS,
  buildAdminInventory,
  parseAdminInventoryFilter,
  type AdminInventoryFilter,
  type AdminInventoryPropertyRow,
} from "@/features/properties/admin-inventory";
import { isOfflineLocalDev } from "@/lib/supabase/config";
import { createServerClient } from "@/lib/supabase/server";

export const instant = false;

function formatPriceInr(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function statusBadge(status: AdminInventoryFilter) {
  switch (status) {
    case "published":
      return {
        label: "Published",
        className: "border-emerald-200 bg-emerald-50 text-emerald-800",
      };
    case "submitted":
      return {
        label: "Pending review",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    case "approved":
      return {
        label: "Approved",
        className: "border-blue-200 bg-blue-50 text-blue-800",
      };
    case "rejected":
      return {
        label: "Rejected",
        className: "border-red-200 bg-red-50 text-red-800",
      };
    case "archived":
      return {
        label: "Archived",
        className: "border-zinc-300 bg-zinc-100 text-zinc-700",
      };
    case "draft":
    case "all":
      return {
        label: "Draft",
        className: "border-zinc-200 bg-zinc-50 text-zinc-700",
      };
  }
}

export default async function AdminListingsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await connection();
  if (isOfflineLocalDev()) return <OfflinePortalNotice area="Admin property moderation" />;
  const client = await createServerClient();
  await requireAal2Admin({ client });

  const resolvedSearchParams = await searchParams;
  const activeFilter = parseAdminInventoryFilter(resolvedSearchParams.status);

  const { data, error } = await client
    .from("properties")
    .select(
      "id, owner_id, slug, archived_at, published_revision_id, updated_at, owner:profiles!properties_owner_id_fkey(id, full_name, agency_name), property_revisions!property_revisions_property_id_fkey(id, title, locality, city, price_inr, property_type, listing_intent, status, revision_number, updated_at)",
    )
    .order("updated_at", { ascending: false });

  const inventory = buildAdminInventory(
    ((data ?? []) as unknown as AdminInventoryPropertyRow[]),
    activeFilter,
  );

  const activeTabLabel =
    ADMIN_INVENTORY_TABS.find((tab) => tab.value === activeFilter)?.label.toLowerCase() ?? "all";

  return (
    <main className="px-5 py-10 sm:px-8 lg:px-10">
      <div className="mx-auto max-w-6xl">
        <p className="text-sm font-semibold text-[var(--sat-red)]">ADMIN INVENTORY</p>
        <h1 className="mt-2 text-3xl font-bold">Property moderation &amp; inventory</h1>
        <p className="mt-2 max-w-2xl leading-7 text-zinc-600">
          Monitor every listing across published, pending review, approved, draft, rejected, and archived states with AAL2-protected access.
        </p>

        <nav aria-label="Filter listings by status" className="mt-6 flex flex-wrap gap-2">
          {ADMIN_INVENTORY_TABS.map((tab) => {
            const selected = tab.value === activeFilter;
            const href =
              tab.value === "all"
                ? "/admin/listings"
                : `/admin/listings?status=${tab.value}`;
            return (
              <Link
                aria-current={selected ? "page" : undefined}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? "border-[var(--sat-red)] bg-red-50 text-[var(--sat-red)]"
                    : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300"
                }`}
                href={href}
                key={tab.value}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] opacity-75">({inventory.counts[tab.value]})</span>
              </Link>
            );
          })}
        </nav>

        {error ? (
          <section className="mt-8 rounded-xl border border-red-200 bg-red-50 p-6" role="alert">
            <h2 className="font-bold text-red-900">Property inventory unavailable</h2>
            <p className="mt-1 text-sm text-red-800">
              The inventory could not be loaded safely. No listing state changed.
            </p>
          </section>
        ) : !inventory.items.length ? (
          <section className="mt-8 rounded-xl border border-zinc-200 bg-white p-7">
            <h2 className="font-bold">
              {activeFilter === "all"
                ? "No properties in inventory"
                : `No ${activeTabLabel} properties`}
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              {activeFilter === "all"
                ? "Submitted, draft, published, rejected, and archived properties will appear here."
                : "No properties currently match this status filter."}
            </p>
          </section>
        ) : (
          <section aria-label="Property inventory" className="mt-8 grid gap-4">
            {inventory.items.map((item) => {
              const displayRevision = item.targetRevision ?? item.latestRevision;
              const badge = statusBadge(
                activeFilter === "published" && !item.archivedAt
                  ? "published"
                  : activeFilter === "submitted" ||
                      activeFilter === "approved" ||
                      activeFilter === "draft" ||
                      activeFilter === "rejected"
                    ? activeFilter
                    : item.displayStatus,
              );
              const showLiveLink =
                item.publishedRevision &&
                displayRevision &&
                item.publishedRevision.id !== displayRevision.id &&
                !item.archivedAt;

              return (
                <article
                  className="rounded-xl border border-zinc-200 bg-white p-6"
                  key={item.propertyId}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="font-bold text-[var(--sat-charcoal)]">
                        {displayRevision?.title ?? item.slug}
                      </h2>
                      <p className="mt-1 text-sm text-zinc-600">
                        {displayRevision
                          ? `${displayRevision.locality}, ${displayRevision.city} · ${formatPriceInr(displayRevision.price_inr)} · Revision ${displayRevision.revision_number}`
                          : item.slug}
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Owner: <span className="font-medium text-zinc-700">{item.ownerName}</span>
                        {item.ownerAgency ? ` · ${item.ownerAgency}` : ""}
                      </p>
                      {showLiveLink && item.publishedRevision ? (
                        <p className="mt-2 text-xs text-emerald-700">
                          Live published revision (Rev {item.publishedRevision.revision_number}) is active.
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  {displayRevision ? (
                    <div className="mt-5 flex flex-wrap items-center gap-3">
                      <Link
                        className="inline-flex min-h-11 items-center rounded-lg bg-[var(--sat-red)] px-4 py-2 text-sm font-semibold text-white"
                        href={`/admin/listings/${displayRevision.id}`}
                      >
                        Review listing
                      </Link>
                      {showLiveLink && item.publishedRevision ? (
                        <Link
                          className="inline-flex min-h-11 items-center rounded-lg border border-zinc-200 px-4 py-2 text-sm font-semibold text-zinc-700 hover:border-zinc-300"
                          href={`/admin/listings/${item.publishedRevision.id}`}
                        >
                          View published revision
                        </Link>
                      ) : null}
                      {item.archivedAt ? (
                        <AdminListingArchiveControl
                          intent="restore"
                          propertyId={item.propertyId}
                          revisionId={displayRevision.id}
                        />
                      ) : item.publishedRevision ? (
                        <AdminListingArchiveControl
                          intent="archive"
                          propertyId={item.propertyId}
                          revisionId={item.publishedRevision.id}
                        />
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-4 text-xs text-zinc-500">No revision record available.</p>
                  )}

                  <AdminPermanentDeleteControl
                    propertyId={item.propertyId}
                    propertyTitle={displayRevision?.title ?? item.slug}
                  />
                </article>
              );
            })}
          </section>
        )}
      </div>
    </main>
  );
}
