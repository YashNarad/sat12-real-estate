import Link from "next/link";

import { EnquiryNotesForm } from "@/components/enquiries/EnquiryNotesForm";
import { EnquiryStatusForm } from "@/components/enquiries/EnquiryStatusForm";
import { OfflinePortalNotice } from "@/components/management/OfflinePortalNotice";
import { getOwnerEnquiryNotes, type EnquiryNoteRow } from "@/features/enquiries/notes";
import { getOwnerEnquiries } from "@/features/enquiries/owner";
import type { EnquiryStatus } from "@/features/enquiries/schema";
import { isOfflineLocalDev } from "@/lib/supabase/config";

const statusTabs: Array<{ label: string; value: EnquiryStatus | null }> = [
  { label: "All", value: null },
  { label: "New", value: "new" },
  { label: "Contacted", value: "contacted" },
  { label: "Closed", value: "closed" },
];

function buildUrl({
  status,
  q,
  propertyId,
  page,
}: {
  status?: EnquiryStatus | null;
  q?: string | null;
  propertyId?: string | null;
  page?: number | null;
}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (q) params.set("q", q);
  if (propertyId) params.set("propertyId", propertyId);
  if (page && page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString ? `/dashboard/enquiries?${queryString}` : "/dashboard/enquiries";
}

export default async function EnquiriesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; propertyId?: string; page?: string }>;
}) {
  if (isOfflineLocalDev()) return <OfflinePortalNotice area="Owner buyer enquiries" />;

  const { status, q, propertyId, page } = await searchParams;
  const result = await getOwnerEnquiries({
    status,
    query: q,
    propertyId,
    page,
  });

  const {
    enquiries,
    totalCount,
    currentPage,
    totalPages,
    pageSize,
    filterStatus,
    filterPropertyId,
    searchQuery,
    error,
  } = result;

  const startRecord = (currentPage - 1) * pageSize + 1;
  const endRecord = Math.min(currentPage * pageSize, totalCount);
  const { notesByEnquiryId } =
    !error && enquiries.length > 0
      ? await getOwnerEnquiryNotes(enquiries.map((lead) => lead.id))
      : { notesByEnquiryId: {} as Record<string, EnquiryNoteRow[]> };

  return (
    <main className="px-5 py-10 sm:px-8 lg:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[var(--sat-red)]">BUYER ENQUIRIES</p>
            <h1 className="mt-1 text-3xl font-bold">Property leads</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
              Private buyer messages assigned to your account when they were received.
            </p>
          </div>

          <form
            action="/dashboard/enquiries"
            className="flex w-full items-center gap-2 sm:w-auto"
            method="GET"
            role="search"
          >
            {filterStatus ? (
              <input name="status" type="hidden" value={filterStatus} />
            ) : null}
            {filterPropertyId ? (
              <input name="propertyId" type="hidden" value={filterPropertyId} />
            ) : null}
            <input
              aria-label="Search leads by buyer name or email"
              className="min-h-10 w-full flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-[var(--sat-red)] focus:outline-none sm:w-64"
              defaultValue={searchQuery}
              name="q"
              placeholder="Search buyer name or email…"
              type="search"
            />
            <button
              className="min-h-10 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800"
              type="submit"
            >
              Search
            </button>
            {searchQuery ? (
              <Link
                className="text-xs font-semibold text-zinc-500 hover:text-zinc-900"
                href={buildUrl({ status: filterStatus, propertyId: filterPropertyId })}
              >
                Clear
              </Link>
            ) : null}
          </form>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <nav aria-label="Filter enquiries" className="flex flex-wrap gap-2">
              {statusTabs.map((tab) => {
                const active = filterStatus === tab.value;
                return (
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={`rounded-full border px-3 py-2 text-xs font-semibold ${
                      active
                        ? "border-[var(--sat-red)] bg-red-50 text-[var(--sat-red)]"
                        : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300"
                    }`}
                    href={buildUrl({
                      status: tab.value,
                      q: searchQuery,
                      propertyId: filterPropertyId,
                    })}
                    key={tab.label}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </nav>

            {filterPropertyId ? (
              <Link
                className="rounded-full border border-zinc-300 bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-200"
                href={buildUrl({ status: filterStatus, q: searchQuery })}
              >
                Property filter active ×
              </Link>
            ) : null}
          </div>

          {!error && totalCount > 0 ? (
            <p className="text-xs text-zinc-500">
              Showing <span className="font-semibold text-zinc-800">{startRecord}–{endRecord}</span> of{" "}
              <span className="font-semibold text-zinc-800">{totalCount}</span> leads
            </p>
          ) : null}
        </div>

        {error ? (
          <section className="mt-8 rounded-xl border border-red-200 bg-red-50 p-6" role="alert">
            <h2 className="font-bold text-red-900">Enquiries unavailable</h2>
            <p className="mt-1 text-sm text-red-800">
              Buyer details could not be loaded safely. Try again later.
            </p>
          </section>
        ) : !enquiries.length ? (
          <section className="mt-8 rounded-xl border border-zinc-200 bg-white p-8 text-center">
            <h2 className="text-xl font-bold">No enquiries match this filter</h2>
            <p className="mt-2 text-sm text-zinc-600">
              {searchQuery || filterStatus || filterPropertyId
                ? "Try clearing your search or status filter."
                : "New buyer messages for your published properties will appear here after Stage 5B activation."}
            </p>
            {searchQuery || filterStatus || filterPropertyId ? (
              <Link
                className="mt-4 inline-flex items-center text-sm font-semibold text-[var(--sat-red)] hover:underline"
                href="/dashboard/enquiries"
              >
                Reset filters
              </Link>
            ) : null}
          </section>
        ) : (
          <section aria-label="Property enquiries" className="mt-8 grid gap-4">
            {enquiries.map((lead) => (
              <article className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6" key={lead.id}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-[var(--sat-red)]">
                      <Link
                        className="hover:underline"
                        href={buildUrl({
                          status: filterStatus,
                          q: searchQuery,
                          propertyId: lead.property_id,
                        })}
                      >
                        {lead.submission_revision?.title ?? "Published property"}
                      </Link>
                    </p>
                    <h2 className="mt-1 text-lg font-bold">{lead.name}</h2>
                    <a className="mt-1 block text-sm text-zinc-700 underline" href={`mailto:${lead.email}`}>
                      {lead.email}
                    </a>
                    {lead.phone ? (
                      <a className="mt-1 block text-sm text-zinc-700 underline" href={`tel:${lead.phone}`}>
                        {lead.phone}
                      </a>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold capitalize">
                      {lead.status}
                    </span>
                    <time className="mt-2 block text-xs text-zinc-500">
                      {new Date(lead.created_at).toLocaleString("en-IN")}
                    </time>
                    {lead.contacted_at ? (
                      <p className="mt-1 text-xs text-zinc-500">
                        Contacted on{" "}
                        <time dateTime={lead.contacted_at}>
                          {new Date(lead.contacted_at).toLocaleDateString("en-IN")}
                        </time>
                      </p>
                    ) : null}
                    {lead.closed_at ? (
                      <p className="mt-1 text-xs text-zinc-500">
                        Closed on{" "}
                        <time dateTime={lead.closed_at}>
                          {new Date(lead.closed_at).toLocaleDateString("en-IN")}
                        </time>
                      </p>
                    ) : null}
                  </div>
                </div>
                <p className="my-5 whitespace-pre-wrap rounded-xl bg-zinc-50 p-4 text-sm leading-6 text-zinc-700">
                  {lead.message}
                </p>
                <EnquiryStatusForm enquiryId={lead.id} status={lead.status} />
                <EnquiryNotesForm
                  enquiryId={lead.id}
                  notes={notesByEnquiryId[lead.id] ?? []}
                />
              </article>
            ))}
          </section>
        )}

        {!error && totalPages > 1 ? (
          <nav
            aria-label="Enquiry pagination"
            className="mt-8 flex items-center justify-between border-t border-zinc-200 pt-6"
          >
            {currentPage > 1 ? (
              <Link
                aria-label="Previous page"
                className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                href={buildUrl({
                  status: filterStatus,
                  q: searchQuery,
                  propertyId: filterPropertyId,
                  page: currentPage - 1,
                })}
              >
                Previous
              </Link>
            ) : (
              <span className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-2 text-sm font-semibold text-zinc-300">
                Previous
              </span>
            )}

            <span className="text-sm text-zinc-600">
              Page {currentPage} of {totalPages}
            </span>

            {currentPage < totalPages ? (
              <Link
                aria-label="Next page"
                className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                href={buildUrl({
                  status: filterStatus,
                  q: searchQuery,
                  propertyId: filterPropertyId,
                  page: currentPage + 1,
                })}
              >
                Next
              </Link>
            ) : (
              <span className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-2 text-sm font-semibold text-zinc-300">
                Next
              </span>
            )}
          </nav>
        ) : null}
      </div>
    </main>
  );
}
