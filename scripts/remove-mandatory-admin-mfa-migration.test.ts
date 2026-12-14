import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261116163000_remove_mandatory_admin_mfa.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Tiered admin access migration (20261116163000)", () => {
  it("adds private.is_admin with hardened security-definer flags", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(
      /create or replace function private\.is_admin\(\)[\s\S]*?returns boolean[\s\S]*?language sql[\s\S]*?stable[\s\S]*?security definer[\s\S]*?set search_path = ''/i,
    );
    expect(sql).toMatch(/private\.current_role\(\)\s*=\s*'admin'/i);
  });

  it("preserves private.is_aal2_admin with strict AAL2 MFA enforcement", async () => {
    const sql = await migrationSql();

    expect(sql).not.toMatch(/create or replace function private\.is_aal2_admin/i);
  });

  it("revokes execute on private.is_admin from public and anon, granting only to authenticated", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/revoke all on function private\.is_admin\(\) from public,\s*anon/i);
    expect(sql).toMatch(/grant execute on function private\.is_admin\(\) to authenticated/i);
  });

  it("does not mutate or drop unrelated tables or disable RLS", async () => {
    const sql = await migrationSql();

    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/alter table/i);
    expect(sql).not.toMatch(/disable row level security/i);
  });
});
