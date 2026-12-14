import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261208120000_admin_restore_and_lifecycle_audit.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Stage 1D admin restore and lifecycle audit migration", () => {
  it("defines restore_listing with AAL2 enforcement, row locking, and archive-state validation", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create function public\.restore_listing\(\s*p_property_id uuid\s*\)/i);
    expect(sql).toMatch(/returns public\.properties/i);
    expect(sql).toMatch(/security definer\s+set search_path = ''/i);
    expect(sql).toMatch(/if not private\.is_aal2_admin\(\)/i);
    expect(sql).toMatch(/from public\.properties[\s\S]+for update/i);
    expect(sql).toMatch(/v_property\.archived_at is null/i);
    expect(sql).toMatch(/set archived_at = null/i);
    expect(sql).toMatch(/SAT12_STALE_PROPERTY_STATE/i);
    expect(sql).not.toMatch(/published_revision_id\s*=\s*null/i);
  });

  it("updates archive_listing and records immutable lifecycle audit entries for both archive and restore", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create table public\.listing_lifecycle_audit_log/i);
    expect(sql).toMatch(/action text not null check \(action in \('archived', 'restored'\)\)/i);
    expect(sql).toMatch(/alter table public\.listing_lifecycle_audit_log enable row level security/i);
    expect(sql).toMatch(/grant select on public\.listing_lifecycle_audit_log to authenticated/i);
    expect(sql).not.toMatch(/grant\s+(insert|update|delete)[^;]+listing_lifecycle_audit_log/i);
    expect(sql).toMatch(/create or replace function public\.archive_listing\(\s*p_property_id uuid\s*\)/i);
    expect(sql).toMatch(/insert into public\.listing_lifecycle_audit_log[\s\S]*'archived'/i);
    expect(sql).toMatch(/insert into public\.listing_lifecycle_audit_log[\s\S]*'restored'/i);
  });

  it("restricts RPC execution to authenticated callers and keeps permanent property deletion disabled", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/revoke all on function public\.archive_listing\(uuid\) from public, anon/i);
    expect(sql).toMatch(/revoke all on function public\.restore_listing\(uuid\) from public, anon/i);
    expect(sql).toMatch(/grant execute on function public\.archive_listing\(uuid\) to authenticated/i);
    expect(sql).toMatch(/grant execute on function public\.restore_listing\(uuid\) to authenticated/i);
    expect(sql).not.toMatch(/delete from public\.properties/i);
  });
});
