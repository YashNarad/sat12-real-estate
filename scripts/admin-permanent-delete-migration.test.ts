import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261214120000_admin_permanent_property_removal.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Admin permanent property removal migration", () => {
  it("adds permanently_deleted_at and an independent AAL2-readable deletion audit table", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/add column permanently_deleted_at timestamptz/i);
    expect(sql).toMatch(/create table public\.property_deletion_audit_log/i);
    expect(sql).toMatch(/deletion_mode text not null check \(deletion_mode in \('hard_deleted', 'tombstoned'\)\)/i);
    expect(sql).not.toMatch(/property_deletion_audit_log[\s\S]*references public\.properties/i);
    expect(sql).toMatch(/alter table public\.property_deletion_audit_log enable row level security/i);
    expect(sql).toMatch(/grant select on public\.property_deletion_audit_log to authenticated/i);
    expect(sql).not.toMatch(/grant\s+(?:insert|update|delete)[^;]+public\.property_deletion_audit_log/i);
  });

  it("blocks public reads, enquiries, revisions, publishing, and restoration for permanently deleted properties", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/function private\.can_read_property[\s\S]*p\.permanently_deleted_at is null/i);
    expect(sql).toMatch(/function private\.can_read_property_revision[\s\S]*p\.permanently_deleted_at is null/i);
    expect(sql).toMatch(/function private\.revision_is_editable[\s\S]*p\.permanently_deleted_at is null/i);
    expect(sql).toMatch(/function public\.create_listing_revision[\s\S]*SAT12_PROPERTY_PERMANENTLY_DELETED/i);
    expect(sql).toMatch(/function public\.submit_listing[\s\S]*select r\.\* into v_revision[\s\S]*SAT12_PROPERTY_PERMANENTLY_DELETED/i);
    expect(sql).not.toMatch(/select r\.\*,\s*p\.permanently_deleted_at into v_revision/i);
    expect(sql).toMatch(/function public\.approve_listing[\s\S]*v_revision\.discarded_at is not null[\s\S]*SAT12_PROPERTY_PERMANENTLY_DELETED/i);
    expect(sql).toMatch(/function public\.reject_listing[\s\S]*v_revision\.discarded_at is not null[\s\S]*SAT12_PROPERTY_PERMANENTLY_DELETED/i);
    expect(sql).toMatch(/function public\.publish_listing[\s\S]*SAT12_PROPERTY_PERMANENTLY_DELETED/i);
    expect(sql).toMatch(/function public\.restore_listing[\s\S]*SAT12_PROPERTY_PERMANENTLY_DELETED/i);
    expect(sql).toMatch(/function public\.submit_property_enquiry[\s\S]*v_property\.permanently_deleted_at is not null/i);
  });

  it("rechecks all legal-hold kinds during delayed image cleanup eligibility, RLS, and completion while preserving 30-day retention", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create function private\.storage_cleanup_item_has_legal_hold/i);
    expect(sql).toMatch(/storage_cleanup_item_has_legal_hold[\s\S]*h\.released_at is null/i);
    expect(sql).toMatch(/storage_cleanup_item_has_legal_hold[\s\S]*parse_property_image_path/i);
    expect(sql).toMatch(/storage_cleanup_item_has_legal_hold[\s\S]*from public\.enquiries/i);
    expect(sql).toMatch(/storage_cleanup_item_has_legal_hold[\s\S]*from public\.listing_approvals/i);
    expect(sql).toMatch(/create or replace function private\.can_retention_delete_property_image_object[\s\S]*q\.eligible_at <= now\(\)[\s\S]*not private\.storage_cleanup_item_has_legal_hold/i);
    expect(sql).toMatch(/create or replace function public\.list_eligible_storage_cleanup[\s\S]*q\.eligible_at <= now\(\)[\s\S]*not private\.storage_cleanup_item_has_legal_hold/i);
    expect(sql).toMatch(/create or replace function public\.complete_storage_cleanup[\s\S]*storage_cleanup_item_has_legal_hold[\s\S]*SAT12_LEGAL_HOLD_ACTIVE/i);
  });

  it("enforces AAL2, locking, all legal holds, 30-day image queueing, and hard-delete vs restricted tombstone", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create function public\.permanently_delete_property\(\s*p_property_id uuid,\s*p_reason text\s*\)/i);
    expect(sql).toMatch(/security definer/i);
    expect(sql).toMatch(/set search_path = ''/i);
    expect(sql).toMatch(/private\.is_aal2_admin\(\)/i);
    expect(sql).toMatch(/SAT12_DELETION_REASON_REQUIRED/i);
    expect(sql).toMatch(/SAT12_LEGAL_HOLD_ACTIVE/i);
    for (const kind of ["property", "revision", "image", "enquiry", "approval"]) {
      expect(sql).toMatch(new RegExp(`h\\.entity_kind = '${kind}'`, "i"));
    }
    expect(sql).toMatch(/storage_cleanup_queue_reason_check[\s\S]*'property_deleted'/i);
    expect(sql).toMatch(/now\(\) \+ interval '30 days'/i);
    expect(sql).toMatch(/other_rev\.property_id <> v_property\.id/i);
    expect(sql).not.toMatch(/delete from public\.enquiries/i);
    expect(sql).not.toMatch(/delete from public\.listing_approvals/i);
    expect(sql).not.toMatch(/on delete cascade/i);
    expect(sql).toMatch(/grant execute on function public\.permanently_delete_property\(uuid, text\) to authenticated/i);
  });
});
