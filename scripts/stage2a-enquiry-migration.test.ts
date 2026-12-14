import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  "supabase/migrations/20261209120000_stage2a_enquiry_consent_and_spam.sql",
);

async function migrationSql() {
  return readFile(migrationPath, "utf8");
}

describe("Stage 2A enquiry consent and spam migration", () => {
  it("records consent timestamp and policy version in submit_property_enquiry", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/add column consent_accepted_at timestamptz/i);
    expect(sql).toMatch(/add column consent_policy_version text/i);
    expect(sql).toMatch(/SAT12_ENQUIRY_CONSENT_REQUIRED/i);
    expect(sql).toMatch(/consent_accepted_at, consent_policy_version/i);
    expect(sql).toMatch(/statement_timestamp\(\), v_policy_version/i);
    expect(sql).toMatch(/SAT12_ENQUIRY_DUPLICATE/i);
    expect(sql).toMatch(/SAT12_ENQUIRY_RATE_LIMITED/i);
    expect(sql).toMatch(/SAT12_ENQUIRY_BACKEND_UNAVAILABLE/i);
  });

  it("uses a separate AAL2-only spam flag instead of altering enquiry_status enum", async () => {
    const sql = await migrationSql();

    expect(sql).toMatch(/add column is_spam boolean not null default false/i);
    expect(sql).toMatch(/add column spam_marked_at timestamptz/i);
    expect(sql).toMatch(/add column spam_marked_by uuid references public\.profiles/i);
    expect(sql).not.toMatch(/alter type public\.enquiry_status/i);
    expect(sql).toMatch(/create function public\.set_enquiry_spam\([\s\S]*private\.is_aal2_admin\(\)/i);
    expect(sql).toMatch(/SAT12_AAL2_ADMIN_REQUIRED/i);
    expect(sql).toMatch(/grant execute on function public\.set_enquiry_spam\(uuid, boolean\) to authenticated/i);
  });
});
