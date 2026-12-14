import "server-only";

import { z } from "zod";

import { requireRole } from "@/features/auth/authorization";
import { createServerClient } from "@/lib/supabase/server";
import { sanitizeEnquirySearchQuery } from "./admin";
import { enquiryStatusSchema, type EnquiryStatus } from "./schema";

export const OWNER_ENQUIRY_PAGE_SIZE = 20;

export const OWNER_ENQUIRY_SELECT = `
  id,
  property_id,
  name,
  email,
  phone,
  message,
  status,
  created_at,
  closed_at,
  submission_revision:property_revisions!enquiries_property_revision_id_at_submission_property_id_fkey(title)
`.replace(/\s+/g, " ").trim();

export interface OwnerEnquiryRow {
  id: string;
  property_id: string;
  name: string;
  email: string;
  phone: string | null;
  message: string;
  status: EnquiryStatus;
  created_at: string;
  contacted_at?: string | null;
  closed_at: string | null;
  submission_revision: { title: string } | null;
}

export interface GetOwnerEnquiriesOptions {
  status?: string | null;
  query?: string | null;
  propertyId?: string | null;
  page?: number | string | null;
  pageSize?: number;
  client?: unknown;
}

export interface OwnerEnquiriesResult {
  enquiries: OwnerEnquiryRow[];
  totalCount: number;
  currentPage: number;
  totalPages: number;
  pageSize: number;
  filterStatus: EnquiryStatus | null;
  filterPropertyId: string | null;
  searchQuery: string;
  error: { code: "QUERY_FAILED" } | null;
}

interface SupabaseOwnerQueryFilter {
  eq(column: string, value: unknown): SupabaseOwnerQueryFilter;
  or(filters: string): SupabaseOwnerQueryFilter;
  order(column: string, options: { ascending: boolean }): SupabaseOwnerQueryFilter;
  range(
    from: number,
    to: number,
  ): Promise<{ data: OwnerEnquiryRow[] | null; count: number | null; error: unknown }>;
}

interface SupabaseOwnerClient {
  from(table: "enquiries"): {
    select(columns: string, options: { count: "exact" }): SupabaseOwnerQueryFilter;
  };
}

export async function getOwnerEnquiries(
  options: GetOwnerEnquiriesOptions = {},
): Promise<OwnerEnquiriesResult> {
  const client = (options.client ?? (await createServerClient())) as SupabaseOwnerClient;

  // Enforce authenticated owner_agent role and scope every query to principal.id
  const principal = await requireRole(["owner_agent"], { client });

  const parsedStatus = enquiryStatusSchema.safeParse(options.status);
  const filterStatus = parsedStatus.success ? parsedStatus.data : null;

  const parsedPropertyId = z.string().uuid().safeParse(options.propertyId);
  const filterPropertyId = parsedPropertyId.success ? parsedPropertyId.data : null;

  const searchQuery = sanitizeEnquirySearchQuery(options.query);

  const rawPage = options.page;
  const parsedPage =
    typeof rawPage === "number"
      ? rawPage
      : typeof rawPage === "string" && /^\d+$/.test(rawPage)
        ? parseInt(rawPage, 10)
        : 1;
  const currentPage = Math.max(1, Math.min(parsedPage, 1000));
  const pageSize = Math.max(1, Math.min(options.pageSize ?? OWNER_ENQUIRY_PAGE_SIZE, 100));
  const offset = (currentPage - 1) * pageSize;

  let queryBuilder = client
    .from("enquiries")
    .select(OWNER_ENQUIRY_SELECT, { count: "exact" })
    .eq("recipient_id", principal.id);

  if (filterStatus) {
    queryBuilder = queryBuilder.eq("status", filterStatus);
  }

  if (filterPropertyId) {
    queryBuilder = queryBuilder.eq("property_id", filterPropertyId);
  }

  if (searchQuery.length >= 2) {
    queryBuilder = queryBuilder.or(`name.ilike.%${searchQuery}%,email.ilike.%${searchQuery}%`);
  }

  const { data, count, error } = await queryBuilder
    .order("created_at", { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (error) {
    return {
      enquiries: [],
      totalCount: 0,
      currentPage,
      totalPages: 1,
      pageSize,
      filterStatus,
      filterPropertyId,
      searchQuery,
      error: { code: "QUERY_FAILED" },
    };
  }

  const totalCount = count ?? (data?.length ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    enquiries: data ?? [],
    totalCount,
    currentPage,
    totalPages,
    pageSize,
    filterStatus,
    filterPropertyId,
    searchQuery,
    error: null,
  };
}
