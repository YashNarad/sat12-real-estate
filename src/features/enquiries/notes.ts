import "server-only";

import { requireAal2Admin, requireRole } from "@/features/auth/authorization";
import { createServerClient } from "@/lib/supabase/server";

export interface EnquiryNoteRow {
  id: string;
  enquiry_id: string;
  author_id: string;
  note: string;
  created_at: string;
  author: { full_name: string | null; role: string } | null;
}

export interface EnquiryNotesResult {
  notesByEnquiryId: Record<string, EnquiryNoteRow[]>;
  unavailable: boolean;
}

interface SupabaseNotesQuery {
  in(column: string, values: string[]): SupabaseNotesQuery;
  order(column: string, options: { ascending: boolean }): Promise<{
    data: EnquiryNoteRow[] | null;
    error: { code?: string; message?: string } | null;
  }>;
}

interface SupabaseNotesClient {
  from(table: "enquiry_notes"): {
    select(columns: string): SupabaseNotesQuery;
  };
}

const ENQUIRY_NOTE_SELECT =
  "id, enquiry_id, author_id, note, created_at, author:profiles!enquiry_notes_author_id_fkey(full_name, role)";

async function fetchNotesForIds(
  client: SupabaseNotesClient,
  enquiryIds: string[],
): Promise<EnquiryNotesResult> {
  const uniqueIds = Array.from(new Set(enquiryIds.filter(Boolean)));
  if (!uniqueIds.length) {
    return { notesByEnquiryId: {}, unavailable: false };
  }

  const { data, error } = await client
    .from("enquiry_notes")
    .select(ENQUIRY_NOTE_SELECT)
    .in("enquiry_id", uniqueIds)
    .order("created_at", { ascending: false });

  if (error) {
    return {
      notesByEnquiryId: {},
      unavailable: true,
    };
  }

  const notesByEnquiryId: Record<string, EnquiryNoteRow[]> = {};
  for (const row of data ?? []) {
    if (!notesByEnquiryId[row.enquiry_id]) {
      notesByEnquiryId[row.enquiry_id] = [];
    }
    notesByEnquiryId[row.enquiry_id].push(row);
  }

  return { notesByEnquiryId, unavailable: false };
}

export async function getOwnerEnquiryNotes(
  enquiryIds: string[],
  options: { client?: unknown } = {},
): Promise<EnquiryNotesResult> {
  const client = (options.client ?? (await createServerClient())) as SupabaseNotesClient;
  await requireRole(["owner_agent"], { client });
  return fetchNotesForIds(client, enquiryIds);
}

export async function getAdminEnquiryNotes(
  enquiryIds: string[],
  options: { client?: unknown } = {},
): Promise<EnquiryNotesResult> {
  const client = (options.client ?? (await createServerClient())) as SupabaseNotesClient;
  await requireAal2Admin({ client });
  return fetchNotesForIds(client, enquiryIds);
}
