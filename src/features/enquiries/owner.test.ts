import { describe, expect, it, vi } from "vitest";

import { AuthorizationError } from "@/features/auth/authorization";
import {
  getOwnerEnquiries,
  OWNER_ENQUIRY_PAGE_SIZE,
  type OwnerEnquiryRow,
} from "./owner";

const sampleLead: OwnerEnquiryRow = {
  id: "20000000-0000-4000-8000-000000000001",
  property_id: "10000000-0000-4000-8000-000000000001",
  name: "Buyer One",
  email: "buyer@example.test",
  phone: "+91 98765 43210",
  message: "Please arrange a viewing.",
  status: "new",
  created_at: "2026-10-27T10:00:00Z",
  closed_at: null,
  submission_revision: { title: "Nagpur home" },
};

function createMockSupabaseClient(config: {
  data?: OwnerEnquiryRow[];
  count?: number;
  error?: unknown;
}) {
  const operations: Array<{ method: string; args: unknown[] }> = [];

  const queryBuilder = {
    eq: (...args: unknown[]) => {
      operations.push({ method: "eq", args });
      return queryBuilder;
    },
    or: (...args: unknown[]) => {
      operations.push({ method: "or", args });
      return queryBuilder;
    },
    order: (...args: unknown[]) => {
      operations.push({ method: "order", args });
      return queryBuilder;
    },
    range: async (...args: unknown[]) => {
      operations.push({ method: "range", args });
      return {
        data: config.error ? null : (config.data ?? [sampleLead]),
        count: config.error ? null : (config.count ?? 1),
        error: config.error ?? null,
      };
    },
  };

  const client = {
    from: (table: string) => {
      operations.push({ method: "from", args: [table] });
      return {
        select: (...args: unknown[]) => {
          operations.push({ method: "select", args });
          return queryBuilder;
        },
      };
    },
  };

  return { client, operations };
}

vi.mock("@/features/auth/authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/authorization")>();
  return {
    ...actual,
    requireRole: vi.fn(async () => ({ id: "owner-a", role: "owner_agent" })),
  };
});

describe("getOwnerEnquiries", () => {
  it("always filters by recipient_id matching the authenticated owner_agent", async () => {
    const { requireRole } = await import("@/features/auth/authorization");
    const { client, operations } = createMockSupabaseClient({});

    const result = await getOwnerEnquiries({ client });

    expect(requireRole).toHaveBeenCalledWith(["owner_agent"], { client });
    expect(operations).toContainEqual({ method: "eq", args: ["recipient_id", "owner-a"] });
    expect(result.enquiries).toHaveLength(1);
    expect(result.totalCount).toBe(1);
    expect(result.error).toBeNull();
  });

  it("propagates AuthorizationError when caller is not an owner_agent", async () => {
    const { requireRole } = await import("@/features/auth/authorization");
    vi.mocked(requireRole).mockRejectedValueOnce(new AuthorizationError("ROLE_REQUIRED"));

    const { client } = createMockSupabaseClient({});

    await expect(getOwnerEnquiries({ client })).rejects.toThrow(AuthorizationError);
  });

  it("applies validated status, propertyId, and sanitized search filters", async () => {
    const { client, operations } = createMockSupabaseClient({});
    const propertyId = "10000000-0000-4000-8000-000000000001";

    const result = await getOwnerEnquiries({
      client,
      status: "contacted",
      propertyId,
      query: "  buyer@example.test; <script> ",
    });

    expect(operations).toContainEqual({ method: "eq", args: ["recipient_id", "owner-a"] });
    expect(operations).toContainEqual({ method: "eq", args: ["status", "contacted"] });
    expect(operations).toContainEqual({ method: "eq", args: ["property_id", propertyId] });
    expect(operations).toContainEqual({
      method: "or",
      args: ["name.ilike.%buyer@example.test script%,email.ilike.%buyer@example.test script%"],
    });
    expect(result.filterStatus).toBe("contacted");
    expect(result.filterPropertyId).toBe(propertyId);
  });

  it("ignores invalid status, propertyId, and short search queries", async () => {
    const { client, operations } = createMockSupabaseClient({});

    const result = await getOwnerEnquiries({
      client,
      status: "spam",
      propertyId: "not-a-uuid",
      query: "a",
    });

    expect(operations.filter((op) => op.method === "eq")).toEqual([
      { method: "eq", args: ["recipient_id", "owner-a"] },
    ]);
    expect(operations.find((op) => op.method === "or")).toBeUndefined();
    expect(result.filterStatus).toBeNull();
    expect(result.filterPropertyId).toBeNull();
    expect(result.searchQuery).toBe("a");
  });

  it("applies bounded pagination, exact counts, and range calculation", async () => {
    const { client, operations } = createMockSupabaseClient({ count: 45 });

    const result = await getOwnerEnquiries({
      client,
      page: "2",
    });

    expect(operations).toContainEqual({
      method: "select",
      args: [expect.any(String), { count: "exact" }],
    });
    expect(operations).toContainEqual({
      method: "range",
      args: [OWNER_ENQUIRY_PAGE_SIZE, OWNER_ENQUIRY_PAGE_SIZE * 2 - 1],
    });
    expect(result.currentPage).toBe(2);
    expect(result.totalPages).toBe(3);
    expect(result.totalCount).toBe(45);
  });

  it("bounds excessive page numbers and handles query failures without leaking DB errors", async () => {
    const { client, operations } = createMockSupabaseClient({
      error: { message: "SQL syntax error near private table" },
    });

    const result = await getOwnerEnquiries({
      client,
      page: "99999",
    });

    expect(operations).toContainEqual({
      method: "range",
      args: [999 * OWNER_ENQUIRY_PAGE_SIZE, 1000 * OWNER_ENQUIRY_PAGE_SIZE - 1],
    });
    expect(result.currentPage).toBe(1000);
    expect(result.error).toEqual({ code: "QUERY_FAILED" });
    expect(result.enquiries).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("SQL syntax");
  });
});
