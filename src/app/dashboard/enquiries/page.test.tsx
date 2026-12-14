import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OwnerEnquiriesResult, OwnerEnquiryRow } from "@/features/enquiries/owner";

const harness = vi.hoisted(() => ({
  calls: [] as unknown[],
  result: {
    enquiries: [] as OwnerEnquiryRow[],
    totalCount: 0,
    currentPage: 1,
    totalPages: 1,
    pageSize: 20,
    filterStatus: null,
    filterPropertyId: null,
    searchQuery: "",
    error: null,
  } as OwnerEnquiriesResult,
}));

vi.mock("@/features/enquiries/owner", () => ({
  getOwnerEnquiries: vi.fn(async (options: unknown) => {
    harness.calls.push(options);
    return harness.result;
  }),
}));

vi.mock("@/features/enquiries/notes", () => ({
  getOwnerEnquiryNotes: vi.fn(async () => ({ notesByEnquiryId: {}, unavailable: false })),
}));

vi.mock("@/components/enquiries/EnquiryStatusForm", () => ({
  EnquiryStatusForm: ({ enquiryId }: { enquiryId: string }) => (
    <div aria-label={`Status controls for ${enquiryId}`} />
  ),
}));

vi.mock("@/components/enquiries/EnquiryNotesForm", () => ({
  EnquiryNotesForm: ({ enquiryId }: { enquiryId: string }) => (
    <div aria-label={`Notes controls for ${enquiryId}`} />
  ),
}));

import EnquiriesPage from "./page";

const sampleLead: OwnerEnquiryRow = {
  id: "lead-1",
  property_id: "10000000-0000-4000-8000-000000000001",
  name: "Buyer",
  email: "buyer@example.test",
  phone: null,
  message: "Please arrange a viewing.",
  status: "new",
  created_at: "2026-10-27T10:00:00Z",
  closed_at: null,
  submission_revision: { title: "Nagpur home" },
};

describe("owner enquiry inbox", () => {
  beforeEach(() => {
    harness.calls = [];
    harness.result = {
      enquiries: [sampleLead],
      totalCount: 1,
      currentPage: 1,
      totalPages: 1,
      pageSize: 20,
      filterStatus: null,
      filterPropertyId: null,
      searchQuery: "",
      error: null,
    };
  });

  it("shows recipient-scoped leads with property context and preserves filters on status tabs", async () => {
    harness.result.searchQuery = "buyer";
    harness.result.filterPropertyId = "10000000-0000-4000-8000-000000000001";

    render(
      await EnquiriesPage({
        searchParams: Promise.resolve({
          q: "buyer",
          propertyId: "10000000-0000-4000-8000-000000000001",
        }),
      }),
    );

    expect(harness.calls).toContainEqual({
      status: undefined,
      query: "buyer",
      propertyId: "10000000-0000-4000-8000-000000000001",
      page: undefined,
    });
    expect(screen.getByText("Nagpur home")).toBeInTheDocument();
    expect(screen.getByText("buyer@example.test")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Contacted" })).toHaveAttribute(
      "href",
      "/dashboard/enquiries?status=contacted&q=buyer&propertyId=10000000-0000-4000-8000-000000000001",
    );
  });

  it("renders pagination controls preserving search, status, and property filters", async () => {
    harness.result = {
      enquiries: [{ ...sampleLead, status: "closed", closed_at: "2026-10-28T12:00:00Z" }],
      totalCount: 45,
      currentPage: 2,
      totalPages: 3,
      pageSize: 20,
      filterStatus: "closed",
      filterPropertyId: null,
      searchQuery: "buyer",
      error: null,
    };

    render(
      await EnquiriesPage({
        searchParams: Promise.resolve({ status: "closed", q: "buyer", page: "2" }),
      }),
    );

    expect(screen.getByText(/Closed on/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Previous page")).toHaveAttribute(
      "href",
      "/dashboard/enquiries?status=closed&q=buyer",
    );
    expect(screen.getByLabelText("Next page")).toHaveAttribute(
      "href",
      "/dashboard/enquiries?status=closed&q=buyer&page=3",
    );
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
  });

  it("renders an empty state with reset action when no leads match", async () => {
    harness.result = {
      enquiries: [],
      totalCount: 0,
      currentPage: 1,
      totalPages: 1,
      pageSize: 20,
      filterStatus: "closed",
      filterPropertyId: null,
      searchQuery: "",
      error: null,
    };

    render(await EnquiriesPage({ searchParams: Promise.resolve({ status: "closed" }) }));

    expect(screen.getByText("No enquiries match this filter")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reset filters" })).toHaveAttribute(
      "href",
      "/dashboard/enquiries",
    );
  });

  it("does not expose database errors", async () => {
    harness.result.enquiries = [];
    harness.result.error = { code: "QUERY_FAILED" };

    render(await EnquiriesPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enquiries unavailable");
  });
});
