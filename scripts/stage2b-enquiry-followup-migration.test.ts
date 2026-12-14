import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261209130000_stage2b_enquiry_follow_up.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Stage 2B.2 enquiry follow-up notes and contacted tracking migration", () => {
  it("adds contacted_at and preserves prior contacted_at across status transitions", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/add column contacted_at timestamptz/i);
    expect(sql).toMatch(/create or replace function public\.update_enquiry_status/i);
    expect(sql).toMatch(
      /when p_status = 'contacted' then coalesce\(contacted_at, statement_timestamp\(\)\)/i,
    );
    expect(sql).toMatch(/else contacted_at/i);
    expect(sql).toMatch(/for update/i);
  });

  it("creates enquiry_notes with strict RLS excluding buyers/senders and immutable writes", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create table public\.enquiry_notes/i);
    expect(sql).toMatch(/enquiry_id uuid not null references public\.enquiries \(id\) on delete cascade/i);
    expect(sql).toMatch(/author_id uuid not null references public\.profiles \(id\) on delete restrict/i);
    expect(sql).toMatch(/char_length\(trim\(note\)\) between 2 and 2000/i);
    expect(sql).toMatch(/alter table public\.enquiry_notes enable row level security/i);
    expect(sql).toMatch(/revoke all on table public\.enquiry_notes from public, anon, authenticated/i);
    expect(sql).toMatch(/grant select on public\.enquiry_notes to authenticated/i);
    expect(sql).not.toMatch(/sender_id/i);
    expect(sql).not.toMatch(/grant\s+(?:insert|update|delete)[^;]+public\.enquiry_notes/i);
  });

  it("adds add_enquiry_note RPC with locking, recipient/AAL2 authorization, and trimmed validation", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create function public\.add_enquiry_note\(\s*p_enquiry_id uuid,\s*p_note text\s*\)/i);
    expect(sql).toMatch(/security definer/i);
    expect(sql).toMatch(/set search_path = ''/i);
    expect(sql).toMatch(/SAT12_ENQUIRY_NOTE_INVALID/i);
    expect(sql).toMatch(/SAT12_ENQUIRY_FORBIDDEN/i);
    expect(sql).toMatch(/grant execute on function public\.add_enquiry_note\(uuid, text\) to authenticated/i);
  });
});
