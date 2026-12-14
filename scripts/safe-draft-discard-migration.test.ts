import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261208130000_safe_draft_discard_and_image_retention.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Stage 1E safe draft discard and image retention migration", () => {
  it("tracks discarded revisions while allowing a new working draft on published listings", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/add column discarded_at timestamptz/i);
    expect(sql).toMatch(/property_revisions_one_working_idx[\s\S]*and discarded_at is null/i);
    expect(sql).toMatch(/function private\.revision_is_editable[\s\S]*r\.discarded_at is null/i);
    expect(sql).toMatch(/function public\.submit_listing[\s\S]*v_revision\.discarded_at is not null/i);
  });

  it("discards drafts safely with ownership, legal-hold, published-pointer, and audit preservation checks", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create function public\.discard_draft_revision\(\s*p_revision_id uuid\s*\)/i);
    expect(sql).toMatch(/if not private\.is_owner_agent\(\)/i);
    expect(sql).toMatch(/v_property\.owner_id <> \(select auth\.uid\(\)\)/i);
    expect(sql).toMatch(/v_property\.published_revision_id = v_revision\.id/i);
    expect(sql).toMatch(/SAT12_LEGAL_HOLD_ACTIVE/i);
    expect(sql).toMatch(/from public\.listing_approvals/i);
    expect(sql).toMatch(/from public\.listing_lifecycle_audit_log/i);
    expect(sql).toMatch(/from public\.listing_badge_audit_log/i);
    expect(sql).toMatch(/set discarded_at = now\(\)/i);
    expect(sql).not.toMatch(/delete from public\.listing_approvals/i);
    expect(sql).not.toMatch(/delete from public\.listing_badge_audit_log/i);
  });

  it("queues orphaned Storage objects for AAL2 retention cleanup instead of deleting objects prematurely", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/create table public\.storage_cleanup_queue/i);
    expect(sql).toMatch(/eligible_at timestamptz not null default \(now\(\) \+ interval '30 days'\)/i);
    expect(sql).toMatch(/insert into public\.storage_cleanup_queue/i);
    expect(sql).toMatch(/create function private\.can_retention_delete_property_image_object/i);
    expect(sql).toMatch(/create policy "aal2 admins delete retention queued property images"/i);
    expect(sql).toMatch(/create function public\.list_eligible_storage_cleanup/i);
    expect(sql).toMatch(/create function public\.complete_storage_cleanup/i);
    expect(sql).toMatch(/SAT12_CLEANUP_ITEM_ALREADY_CLEANED/i);
    expect(sql).toMatch(/SAT12_STORAGE_OBJECT_STILL_EXISTS/i);
    expect(sql).toMatch(/insert into public\.retention_audit_log/i);
  });

  it("blocks discarded revisions from uploading or deleting Storage objects directly during retention", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(
      /create or replace function private\.can_insert_property_image_object[\s\S]*and r\.discarded_at is null/i,
    );
    expect(sql).toMatch(
      /create or replace function private\.can_delete_property_image_metadata[\s\S]*and r\.discarded_at is null/i,
    );
  });

  it("prevents already-cleaned queue items from being completed again or double-logged", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(
      /create function public\.complete_storage_cleanup[\s\S]*if v_item\.cleaned_at is not null then[\s\S]*SAT12_CLEANUP_ITEM_ALREADY_CLEANED/i,
    );
  });
});
