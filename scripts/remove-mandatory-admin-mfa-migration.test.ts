import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261116163000_remove_mandatory_admin_mfa.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Remove mandatory admin MFA migration", () => {
  it("updates private.is_aal2_admin with hardened security-definer flags", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(
      /create or replace function private\.is_aal2_admin\(\)[\s\S]*?returns boolean[\s\S]*?language sql[\s\S]*?stable[\s\S]*?security definer[\s\S]*?set search_path = ''/i,
    );
  });

  it("checks private.current_role() = 'admin' and removes the AAL2 requirement", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/private\.current_role\(\)\s*=\s*'admin'/i);
    expect(sql).not.toMatch(/auth\.jwt\(\)\s*->>\s*'aal'/i);
    expect(sql).not.toMatch(/'aal2'/i);
  });

  it("revokes execute from public and anon, granting only to authenticated", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/revoke all on function private\.is_aal2_admin\(\) from public,\s*anon/i);
    expect(sql).toMatch(/grant execute on function private\.is_aal2_admin\(\) to authenticated/i);
  });

  it("does not mutate or drop unrelated tables, policies, or RPCs", async () => {
    const sql = await migrationSql();

    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/drop policy/i);
    expect(sql).not.toMatch(/alter table/i);
    expect(sql).not.toMatch(/disable row level security/i);
  });
});
