import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  selected: "",
  fromCalls: 0,
  requireAal2Admin: vi.fn(async () => ({ id: "admin-1", role: "admin", aal: "aal2" })),
  result: { data: [] as Array<Record<string, unknown>>, error: null as unknown },
}));

vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/app/actions/moderation", () => ({
  moderateListing: vi.fn(async () => ({ ok: true, message: "" })),
  permanentlyDeletePropertyAction: vi.fn(async () => ({ ok: true, message: "" })),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/features/auth/authorization", () => ({
  requireAal2Admin: harness.requireAal2Admin,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    from: () => {
      harness.fromCalls += 1;
      return {
        select: (columns: string) => {
          harness.selected = columns;
          return {
            order: async () => harness.result,
          };
        },
      };
    },
  })),
}));

import AdminListingsPage from "./page";

function sampleInventory() {
  return [
    {
      id: "prop-published",
      owner_id: "owner-1",
      slug: "dharampeth-villa",
      archived_at: null,
      published_revision_id: "rev-pub",
      updated_at: "2026-10-25T10:00:00Z",
      owner: { id: "owner-1", full_name: "Asha Deshmukh", agency_name: "Nagpur Homes" },
      property_revisions: [
        {
          id: "rev-pub",
          title: "Dharampeth Villa",
          locality: "Dharampeth",
          city: "Nagpur",
          price_inr: 12500000,
          property_type: "villa",
          listing_intent: "buy",
          status: "published",
          revision_number: 1,
          updated_at: "2026-10-25T10:00:00Z",
        },
      ],
    },
    {
      id: "prop-submitted",
      owner_id: "owner-2",
      slug: "3-bhk-spacious",
      archived_at: null,
      published_revision_id: null,
      updated_at: "2026-10-25T09:00:00Z",
      owner: { id: "owner-2", full_name: "Rohan Joshi", agency_name: null },
      property_revisions: [
        {
          id: "rev-sub",
          title: "3 bhk spacious",
          locality: "Civil Lines",
          city: "Nagpur",
          price_inr: 8200000,
          property_type: "apartment",
          listing_intent: "buy",
          status: "submitted",
          revision_number: 1,
          updated_at: "2026-10-25T09:00:00Z",
        },
      ],
    },
    {
      id: "prop-draft",
      owner_id: "owner-1",
      slug: "draft-plot",
      archived_at: null,
      published_revision_id: null,
      updated_at: "2026-10-25T08:00:00Z",
      owner: { id: "owner-1", full_name: "Asha Deshmukh", agency_name: "Nagpur Homes" },
      property_revisions: [
        {
          id: "rev-draft",
          title: "Wardha Road Plot",
          locality: "Wardha Road",
          city: "Nagpur",
          price_inr: 4500000,
          property_type: "plot",
          listing_intent: "buy",
          status: "draft",
          revision_number: 1,
          updated_at: "2026-10-25T08:00:00Z",
        },
      ],
    },
    {
      id: "prop-rejected",
      owner_id: "owner-3",
      slug: "rejected-flat",
      archived_at: null,
      published_revision_id: null,
      updated_at: "2026-10-25T07:00:00Z",
      owner: { id: "owner-3", full_name: null, agency_name: null },
      property_revisions: [
        {
          id: "rev-rej",
          title: "Rejected Flat",
          locality: "Manish Nagar",
          city: "Nagpur",
          price_inr: 3500000,
          property_type: "apartment",
          listing_intent: "rent",
          status: "rejected",
          revision_number: 1,
          updated_at: "2026-10-25T07:00:00Z",
        },
      ],
    },
    {
      id: "prop-archived",
      owner_id: "owner-2",
      slug: "archived-house",
      archived_at: "2026-10-24T12:00:00Z",
      published_revision_id: "rev-arch",
      updated_at: "2026-10-24T12:00:00Z",
      owner: { id: "owner-2", full_name: "Rohan Joshi", agency_name: null },
      property_revisions: [
        {
          id: "rev-arch",
          title: "Archived Bungalow",
          locality: "Sadar",
          city: "Nagpur",
          price_inr: 15000000,
          property_type: "independent_house",
          listing_intent: "buy",
          status: "published",
          revision_number: 1,
          updated_at: "2026-10-24T12:00:00Z",
        },
      ],
    },
  ];
}

describe("AdminListingsPage", () => {
  beforeEach(() => {
    harness.selected = "";
    harness.fromCalls = 0;
    harness.result = { data: [], error: null };
    harness.requireAal2Admin.mockReset();
    harness.requireAal2Admin.mockResolvedValue({ id: "admin-1", role: "admin", aal: "aal2" });
  });

  it("handles an empty inventory after AAL2 authorization", async () => {
    render(await AdminListingsPage({ searchParams: Promise.resolve({}) }));
    expect(harness.requireAal2Admin).toHaveBeenCalledTimes(1);
    expect(harness.selected).toContain("property_revisions!property_revisions_property_id_fkey");
    expect(harness.selected).toContain("profiles!properties_owner_id_fkey");
    expect(screen.getByRole("heading", { name: "No properties in inventory" })).toBeInTheDocument();
  });

  it("blocks non-admin or non-AAL2 users before querying inventory", async () => {
    harness.requireAal2Admin.mockRejectedValueOnce(new Error("ROLE_REQUIRED"));

    await expect(
      AdminListingsPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("ROLE_REQUIRED");
    expect(harness.fromCalls).toBe(0);
  });

  it("keeps inventory errors scoped to the admin workspace", async () => {
    harness.result = { data: [], error: { code: "42501" } };
    render(await AdminListingsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Property inventory unavailable" })).toBeInTheDocument();
  });

  it("shows published, submitted, draft, rejected, and archived listings with owner details and review links", async () => {
    harness.result = { data: sampleInventory(), error: null };
    render(await AdminListingsPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("heading", { name: "Dharampeth Villa" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "3 bhk spacious" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Wardha Road Plot" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Rejected Flat" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Archived Bungalow" })).toBeInTheDocument();

    expect(screen.getAllByText(/Asha Deshmukh/)).toHaveLength(2);
    expect(screen.getAllByText(/Nagpur Homes/)).toHaveLength(2);
    expect(screen.getAllByText(/Rohan Joshi/)).toHaveLength(2);

    const reviewLinks = screen.getAllByRole("link", { name: "Review listing" });
    expect(reviewLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/admin/listings/rev-pub",
      "/admin/listings/rev-sub",
      "/admin/listings/rev-draft",
      "/admin/listings/rev-rej",
      "/admin/listings/rev-arch",
    ]);
    expect(screen.getAllByRole("button", { name: "Archive property" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Restore property" })).toHaveLength(1);
  });

  it("filters inventory by status query parameter and renders an empty filtered state when none match", async () => {
    harness.result = { data: sampleInventory(), error: null };

    const { rerender } = render(
      await AdminListingsPage({ searchParams: Promise.resolve({ status: "published" }) }),
    );
    expect(screen.getByRole("heading", { name: "Dharampeth Villa" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "3 bhk spacious" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Archived Bungalow" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review listing" })).toHaveAttribute(
      "href",
      "/admin/listings/rev-pub",
    );

    rerender(await AdminListingsPage({ searchParams: Promise.resolve({ status: "archived" }) }));
    expect(screen.getByRole("heading", { name: "Archived Bungalow" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Dharampeth Villa" })).not.toBeInTheDocument();

    rerender(await AdminListingsPage({ searchParams: Promise.resolve({ status: "approved" }) }));
    expect(screen.getByRole("heading", { name: "No approved properties" })).toBeInTheDocument();
  });
});
