/**
 * Regression tests for the owner properties dashboard page.
 *
 * PGRST201 fix: properties has two FK relationships to property_revisions
 * (one-to-many via property_revisions_property_id_fkey, and a published_revision_id FK).
 * Without the FK hint PostgREST returns HTTP 300 (Multiple Choices / PGRST201) which the
 * page surfaced as "Properties unavailable". The fix adds
 * property_revisions!property_revisions_property_id_fkey in the select string.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const OWNER_ID = "owner-1";
const OTHER_OWNER_ID = "owner-2";

// Capture every select string and eq filter the mock receives so we assert explicit ownership filtering.
const harness = vi.hoisted(() => ({
  lastSelect: "" as string,
  ownerFilter: null as { column: string; value: string } | null,
  requireRole: vi.fn(async () => ({
    id: "owner-1",
    email: "agent1@sat12.test",
    fullName: "Agent One",
    role: "owner_agent" as const,
    aal: "aal1" as const,
    mfaVerifiedAt: null,
  })),
  resolvedWith: { data: null as unknown, error: null as unknown },
}));

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/features/auth/authorization", () => ({
  requireRole: harness.requireRole,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    from: () => ({
      select: (cols: string) => {
        harness.lastSelect = cols;
        return {
          eq: (column: string, value: string) => {
            harness.ownerFilter = { column, value };
            return {
              order: async () => {
                if (harness.resolvedWith.error || !Array.isArray(harness.resolvedWith.data)) {
                  return harness.resolvedWith;
                }
                return {
                  data: (harness.resolvedWith.data as Array<{ owner_id?: string }>).filter(
                    (row) => row.owner_id === value,
                  ),
                  error: null,
                };
              },
            };
          },
        };
      },
    }),
  })),
}));

vi.mock("@/app/actions/properties", () => ({
  deletePropertyDraftAction: vi.fn(async () => ({ ok: false, code: "VALIDATION", message: "" })),
}));

vi.mock("@/components/dashboard/DeleteDraftButton", () => ({
  DeleteDraftButton: ({
    revisionId,
    confirmMessage,
  }: {
    revisionId: string;
    confirmMessage?: string;
  }) => (
    <button
      aria-label="Delete this draft revision"
      data-confirm-message={confirmMessage}
      data-revision-id={revisionId}
      type="submit"
    >
      Delete draft
    </button>
  ),
}));

import OwnerPropertiesPage from "./page";

describe("OwnerPropertiesPage", () => {
  it("uses the FK hint to disambiguate the property_revisions embed and filters by authenticated owner_id", async () => {
    harness.ownerFilter = null;
    harness.resolvedWith = { data: [], error: null };
    render(await OwnerPropertiesPage());
    expect(harness.requireRole).toHaveBeenCalledWith(
      ["owner_agent"],
      expect.objectContaining({ client: expect.any(Object) }),
    );
    expect(harness.ownerFilter).toEqual({ column: "owner_id", value: OWNER_ID });
    expect(harness.lastSelect).toContain("property_revisions!property_revisions_property_id_fkey");
  });

  it("renders the empty-state message when no properties are returned", async () => {
    harness.resolvedWith = { data: [], error: null };
    render(await OwnerPropertiesPage());
    expect(screen.getByRole("heading", { name: "No properties yet" })).toBeInTheDocument();
  });

  it("renders the error state when Supabase returns an error", async () => {
    harness.resolvedWith = { data: null, error: { code: "PGRST201", message: "Multiple Choices" } };
    render(await OwnerPropertiesPage());
    expect(screen.getByRole("heading", { name: "Properties unavailable" })).toBeInTheDocument();
  });

  it("renders a property card with Edit & photos and Delete draft buttons for an editable draft revision on an already-published property", async () => {
    harness.resolvedWith = {
      data: [
        {
          id: "prop-1",
          owner_id: OWNER_ID,
          slug: "nagpur-flat-1",
          archived_at: null,
          published_revision_id: "rev-pub-1",
          property_revisions: [
            {
              id: "rev-2",
              title: "3BHK Flat in Civil Lines",
              status: "draft",
              revision_number: 2,
              rejection_reason: null,
              updated_at: "2026-10-20T12:00:00Z",
            },
          ],
        },
      ],
      error: null,
    };
    render(await OwnerPropertiesPage());
    expect(screen.getByRole("heading", { name: "3BHK Flat in Civil Lines" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit & photos" })).toHaveAttribute(
      "href",
      "/dashboard/properties/rev-2",
    );
    const deleteBtn = screen.getByRole("button", { name: "Delete this draft revision" });
    expect(deleteBtn).toBeInTheDocument();
    expect(deleteBtn).toHaveAttribute("data-revision-id", "rev-2");
  });

  it("renders Delete draft button with dashboard-removal confirmation on first draft (when published_revision_id is null)", async () => {
    harness.resolvedWith = {
      data: [
        {
          id: "prop-1",
          owner_id: OWNER_ID,
          slug: "nagpur-flat-1",
          archived_at: null,
          published_revision_id: null,
          property_revisions: [
            {
              id: "rev-1",
              title: "Unpublished First Draft",
              status: "draft",
              revision_number: 1,
              rejection_reason: null,
              updated_at: "2026-10-20T12:00:00Z",
            },
          ],
        },
      ],
      error: null,
    };
    render(await OwnerPropertiesPage());
    expect(screen.getByRole("heading", { name: "Unpublished First Draft" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit & photos" })).toBeInTheDocument();
    const deleteBtn = screen.getByRole("button", { name: "Delete this draft revision" });
    expect(deleteBtn).toHaveAttribute("data-revision-id", "rev-1");
    expect(deleteBtn).toHaveAttribute(
      "data-confirm-message",
      "Are you sure you want to delete this draft? This draft will be removed from your dashboard.",
    );
  });

  it("does not render Delete draft button when revision is published", async () => {
    harness.resolvedWith = {
      data: [
        {
          id: "prop-1",
          owner_id: OWNER_ID,
          slug: "nagpur-flat-1",
          archived_at: null,
          published_revision_id: "rev-1",
          property_revisions: [
            {
              id: "rev-1",
              title: "Published Listing",
              status: "published",
              revision_number: 1,
              rejection_reason: null,
              updated_at: "2026-10-20T12:00:00Z",
            },
          ],
        },
      ],
      error: null,
    };
    render(await OwnerPropertiesPage());
    expect(screen.getByRole("heading", { name: "Published Listing" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit & photos" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
  });

  it("shows only the authenticated agent's properties and excludes another agent's published listings and drafts", async () => {
    harness.resolvedWith = {
      data: [
        {
          id: "prop-own",
          owner_id: OWNER_ID,
          slug: "agent-1-home",
          archived_at: null,
          published_revision_id: "rev-own-1",
          property_revisions: [
            {
              id: "rev-own-1",
              title: "Agent 1 Published Villa",
              status: "published",
              revision_number: 1,
              rejection_reason: null,
              updated_at: "2026-10-20T12:00:00Z",
            },
          ],
        },
        {
          id: "prop-other-pub",
          owner_id: OTHER_OWNER_ID,
          slug: "agent-2-published",
          archived_at: null,
          published_revision_id: "rev-other-pub",
          property_revisions: [
            {
              id: "rev-other-pub",
              title: "Agent 2 Published Plot",
              status: "published",
              revision_number: 1,
              rejection_reason: null,
              updated_at: "2026-10-20T12:00:00Z",
            },
          ],
        },
        {
          id: "prop-other-draft",
          owner_id: OTHER_OWNER_ID,
          slug: "agent-2-draft",
          archived_at: null,
          published_revision_id: null,
          property_revisions: [
            {
              id: "rev-other-draft",
              title: "Agent 2 Secret Draft",
              status: "draft",
              revision_number: 1,
              rejection_reason: null,
              updated_at: "2026-10-20T12:00:00Z",
            },
          ],
        },
      ],
      error: null,
    };

    render(await OwnerPropertiesPage());

    expect(harness.ownerFilter).toEqual({ column: "owner_id", value: OWNER_ID });
    expect(screen.getByRole("heading", { name: "Agent 1 Published Villa" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Agent 2 Published Plot" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Agent 2 Secret Draft" })).not.toBeInTheDocument();
  });
});
