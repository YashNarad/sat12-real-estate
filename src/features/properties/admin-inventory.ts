import type { RevisionStatus } from "@/types/managed-property";

export type AdminInventoryFilter =
  | "all"
  | "published"
  | "submitted"
  | "approved"
  | "draft"
  | "rejected"
  | "archived";

export const ADMIN_INVENTORY_TABS: ReadonlyArray<{
  value: AdminInventoryFilter;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "published", label: "Published" },
  { value: "submitted", label: "Submitted" },
  { value: "approved", label: "Approved" },
  { value: "draft", label: "Draft" },
  { value: "rejected", label: "Rejected" },
  { value: "archived", label: "Archived" },
];

const VALID_FILTERS = new Set<AdminInventoryFilter>(
  ADMIN_INVENTORY_TABS.map((tab) => tab.value),
);

export interface AdminInventoryRevision {
  id: string;
  title: string;
  locality: string;
  city: string;
  price_inr: number;
  property_type: string;
  listing_intent: string;
  status: RevisionStatus;
  revision_number: number;
  discarded_at?: string | null;
  updated_at: string;
}

export interface AdminInventoryOwner {
  id: string;
  full_name: string | null;
  agency_name: string | null;
}

export interface AdminInventoryPropertyRow {
  id: string;
  owner_id: string;
  slug: string;
  archived_at: string | null;
  published_revision_id: string | null;
  updated_at: string;
  owner: AdminInventoryOwner | AdminInventoryOwner[] | null;
  property_revisions:
    | AdminInventoryRevision[]
    | AdminInventoryRevision
    | null;
}

export interface AdminInventoryItem {
  propertyId: string;
  slug: string;
  archivedAt: string | null;
  displayStatus: AdminInventoryFilter;
  ownerName: string;
  ownerAgency: string | null;
  ownerId: string;
  targetRevision: AdminInventoryRevision | null;
  publishedRevision: AdminInventoryRevision | null;
  latestRevision: AdminInventoryRevision | null;
}

export function parseAdminInventoryFilter(
  rawStatus: string | undefined,
): AdminInventoryFilter {
  if (rawStatus && VALID_FILTERS.has(rawStatus as AdminInventoryFilter)) {
    return rawStatus as AdminInventoryFilter;
  }
  return "all";
}

function normalizeOwner(
  owner: AdminInventoryPropertyRow["owner"],
  ownerId: string,
) {
  const record = Array.isArray(owner) ? (owner[0] ?? null) : owner;
  const fullName = record?.full_name?.trim();
  const agency = record?.agency_name?.trim() || null;
  return {
    ownerName: fullName || `Agent ${ownerId.slice(0, 8)}`,
    ownerAgency: agency,
  };
}

function normalizeRevisions(
  raw: AdminInventoryPropertyRow["property_revisions"],
): { active: AdminInventoryRevision[]; hadAny: boolean } {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const active = list
    .filter((revision) => !revision.discarded_at)
    .sort((a, b) => b.revision_number - a.revision_number);
  return { active, hadAny: list.length > 0 };
}

function resolveDisplayStatus(
  row: AdminInventoryPropertyRow,
  latestRevision: AdminInventoryRevision | null,
  publishedRevision: AdminInventoryRevision | null,
): AdminInventoryFilter {
  if (row.archived_at) return "archived";
  const status = latestRevision?.status;
  if (
    status === "published" ||
    status === "submitted" ||
    status === "approved" ||
    status === "draft" ||
    status === "rejected"
  ) {
    return status;
  }
  if (publishedRevision) return "published";
  return "draft";
}

function matchesFilter(
  row: AdminInventoryPropertyRow,
  revisions: readonly AdminInventoryRevision[],
  publishedRevision: AdminInventoryRevision | null,
  filter: AdminInventoryFilter,
): AdminInventoryRevision | null | false {
  if (filter === "archived") {
    return row.archived_at ? (publishedRevision ?? revisions[0] ?? null) : false;
  }
  if (row.archived_at) {
    return filter === "all" ? (publishedRevision ?? revisions[0] ?? null) : false;
  }
  if (filter === "all") {
    return revisions[0] ?? publishedRevision ?? null;
  }
  if (filter === "published") {
    return publishedRevision ?? (revisions[0]?.status === "published" ? revisions[0] : null) ?? false;
  }
  const matchingRevision = revisions.find((revision) => revision.status === filter);
  return matchingRevision ?? false;
}

export function buildAdminInventory(
  rows: readonly AdminInventoryPropertyRow[],
  filter: AdminInventoryFilter,
): {
  items: AdminInventoryItem[];
  counts: Record<AdminInventoryFilter, number>;
} {
  const counts: Record<AdminInventoryFilter, number> = {
    all: 0,
    published: 0,
    submitted: 0,
    approved: 0,
    draft: 0,
    rejected: 0,
    archived: 0,
  };

  const items: AdminInventoryItem[] = [];

  for (const row of rows) {
    const { active: revisions, hadAny } = normalizeRevisions(row.property_revisions);
    if (hadAny && revisions.length === 0 && !row.published_revision_id && !row.archived_at) {
      continue;
    }
    const latestRevision = revisions[0] ?? null;
    const publishedRevision = row.published_revision_id
      ? (revisions.find((rev) => rev.id === row.published_revision_id) ?? null)
      : null;

    counts.all += 1;
    if (row.archived_at) {
      counts.archived += 1;
    } else {
      if (publishedRevision || latestRevision?.status === "published") {
        counts.published += 1;
      }
      for (const status of ["submitted", "approved", "draft", "rejected"] as const) {
        if (revisions.some((rev) => rev.status === status)) {
          counts[status] += 1;
        }
      }
    }

    const matchedTarget = matchesFilter(row, revisions, publishedRevision, filter);
    if (matchedTarget === false) continue;

    const { ownerName, ownerAgency } = normalizeOwner(row.owner, row.owner_id);
    items.push({
      propertyId: row.id,
      slug: row.slug,
      archivedAt: row.archived_at,
      displayStatus: resolveDisplayStatus(row, latestRevision, publishedRevision),
      ownerName,
      ownerAgency,
      ownerId: row.owner_id,
      targetRevision: matchedTarget,
      publishedRevision,
      latestRevision,
    });
  }

  return { items, counts };
}
