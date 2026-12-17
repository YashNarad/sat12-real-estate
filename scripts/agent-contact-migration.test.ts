import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261216120000_agent_contact_phone_reveal.sql",
);

describe("Agent contact and secure phone reveal migration", () => {
  it("stores phone numbers in a separate RLS-locked table revoked from anon and authenticated", async () => {
    const sql = await readFile(migrationPath, "utf8");

    expect(sql).toMatch(/create table public\.property_revision_contacts/i);
    expect(sql).toMatch(/revision_id uuid primary key references public\.property_revisions \(id\) on delete cascade/i);
    expect(sql).toMatch(/alter table public\.property_revision_contacts enable row level security/i);
    expect(sql).toMatch(/revoke all on table public\.property_revision_contacts from public,\s*anon,\s*authenticated/i);
    expect(sql).not.toMatch(/grant select on public\.property_revision_contacts/i);
  });

  it("restricts reveal_published_property_contact to service_role with atomic rate limiting and published-only checks", async () => {
    const sql = await readFile(migrationPath, "utf8");

    expect(sql).toMatch(/create function public\.reveal_published_property_contact/i);
    expect(sql).toMatch(/pg_catalog\.pg_advisory_xact_lock/i);
    expect(sql).toMatch(/p\.archived_at is null/i);
    expect(sql).toMatch(/p\.permanently_deleted_at is null/i);
    expect(sql).toMatch(/r\.status = 'published'/i);
    expect(sql).toMatch(/r\.discarded_at is null/i);
    expect(sql).toMatch(
      /revoke all on function public\.reveal_published_property_contact\(uuid,\s*text\) from public,\s*anon,\s*authenticated/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.reveal_published_property_contact\(uuid,\s*text\) to service_role/i,
    );
  });

  it("enforces AAL2 admin for admin review contact access and purges contacts on permanent tombstone", async () => {
    const sql = await readFile(migrationPath, "utf8");

    expect(sql).toMatch(/create function public\.get_admin_revision_contact[\s\S]*?private\.is_aal2_admin\(\)/i);
    expect(sql).toMatch(/create function public\.upsert_revision_contact[\s\S]*?private\.is_owner_agent\(\)/i);
    expect(sql).toMatch(/create trigger purge_contacts_on_property_tombstone/i);
  });
});
