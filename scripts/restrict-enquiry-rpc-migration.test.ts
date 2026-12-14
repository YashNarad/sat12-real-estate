import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261118020000_restrict_enquiry_rpc_to_service_role.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Restrict enquiry RPC to service_role migration", () => {
  it("drops the legacy 5-parameter overload and defines the 6-parameter function with default null sender", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(
      /drop function if exists public\.submit_property_enquiry\(uuid,\s*text,\s*text,\s*text,\s*text\);/i,
    );
    expect(sql).toMatch(
      /create or replace function public\.submit_property_enquiry\([\s\S]*p_sender_id uuid default null/i,
    );
    expect(sql).toMatch(
      /if p_sender_id is null then\s*raise exception using errcode = '23502',\s*message = 'SAT12_ENQUIRY_SENDER_REQUIRED';/i,
    );
    expect(sql).toMatch(
      /if not exists \(select 1 from public\.profiles where id = p_sender_id\)\s*then\s*raise exception using errcode = '23503',\s*message = 'SAT12_ENQUIRY_SENDER_NOT_FOUND';/i,
    );
  });

  it("revokes execute from public, anon, and authenticated and grants exclusively to service_role", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(
      /revoke all on function public\.submit_property_enquiry\(uuid,\s*text,\s*text,\s*text,\s*text,\s*uuid\) from public,\s*anon,\s*authenticated;/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.submit_property_enquiry\(uuid,\s*text,\s*text,\s*text,\s*text,\s*uuid\) to service_role;/i,
    );
  });

  it("does not mutate or drop unrelated tables, policies, or RPCs", async () => {
    const sql = await migrationSql();

    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/drop policy/i);
    expect(sql).not.toMatch(/alter table/i);
    expect(sql).not.toMatch(/disable row level security/i);
    expect(sql).not.toMatch(/update_enquiry_status/i);
  });
});
