import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { AuthorizationError } from "@/features/auth/authorization";

const ADMIN_ID = "10000000-0000-4000-8000-000000000001";
const TARGET_ID = "10000000-0000-4000-8000-000000000002";

const harness = vi.hoisted(() => ({
  authError: null as Error | null,
  profile: { id: "10000000-0000-4000-8000-000000000002", role: "user" } as {
    id: string;
    role: string;
  } | null,
  profileError: null as unknown,
  rpcData: null as unknown,
  rpcError: null as unknown,
  rpcCalls: [] as Array<{ p_target_id: string; p_role: string; p_reason: string }>,
  moderationRpcCalls: [] as Array<{ name: string; args: Record<string, unknown> }>,
  revalidated: [] as string[],
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn((path: string) => harness.revalidated.push(path)),
}));

vi.mock("@/features/auth/authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/authorization")>();
  return {
    ...actual,
    requireAdmin: vi.fn(async () => {
      if (harness.authError) throw harness.authError;
      return { id: ADMIN_ID, role: "admin", aal: "aal1" };
    }),
    requireAal2Admin: vi.fn(async () => {
      if (harness.authError) throw harness.authError;
      return { id: ADMIN_ID, role: "admin", aal: "aal2" };
    }),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: harness.profile, error: harness.profileError }),
        }),
      }),
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "set_user_role") harness.rpcCalls.push(args as { p_target_id: string; p_role: string; p_reason: string });
      else harness.moderationRpcCalls.push({ name, args });
      return { data: harness.rpcData, error: harness.rpcError };
    },
  })),
}));

import {
  approveOwnerAgent,
  moderateListing,
  permanentlyDeletePropertyAction,
} from "./moderation";

function form(target = TARGET_ID, reason = "Approved Nagpur property agent") {
  const data = new FormData();
  data.set("targetProfileId", target);
  data.set("reason", reason);
  return data;
}

describe("owner/agent approval action", () => {
  beforeEach(() => {
    harness.authError = null;
    harness.profile = { id: TARGET_ID, role: "user" };
    harness.profileError = null;
    harness.rpcError = null;
    harness.rpcCalls.length = 0;
    harness.moderationRpcCalls.length = 0;
    harness.revalidated.length = 0;
  });

  it("rejects unauthenticated and non-admin requests before the RPC", async () => {
    for (const code of ["AUTH_REQUIRED", "ROLE_REQUIRED"] as const) {
      harness.authError = new AuthorizationError(code);
      const result = await approveOwnerAgent({ ok: false, message: "" }, form());
      expect(result.ok).toBe(false);
      expect(result.code).toBe(code === "AUTH_REQUIRED" ? "AUTH_REQUIRED" : "FORBIDDEN");
      expect(harness.rpcCalls).toHaveLength(0);
    }
  });

  it("rejects malformed targets and missing audit reasons", async () => {
    const invalidTarget = await approveOwnerAgent({ ok: false, message: "" }, form("not-a-uuid"));
    expect(invalidTarget).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(invalidTarget.fieldErrors?.targetProfileId).toBeDefined();

    const missingReason = await approveOwnerAgent({ ok: false, message: "" }, form(TARGET_ID, " "));
    expect(missingReason).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(missingReason.fieldErrors?.reason).toBeDefined();
    expect(harness.rpcCalls).toHaveLength(0);
  });

  it("rejects self-targeting before profile mutation", async () => {
    const result = await approveOwnerAgent({ ok: false, message: "" }, form(ADMIN_ID));
    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(harness.rpcCalls).toHaveLength(0);
  });

  it("fails closed for missing, inaccessible, or non-user targets", async () => {
    harness.profile = null;
    harness.profileError = new Error("not found");
    await expect(approveOwnerAgent({ ok: false, message: "" }, form())).resolves.toMatchObject({ ok: false, code: "TARGET_UNAVAILABLE" });

    harness.profile = { id: TARGET_ID, role: "owner_agent" };
    harness.profileError = null;
    await expect(approveOwnerAgent({ ok: false, message: "" }, form())).resolves.toMatchObject({ ok: false, code: "STALE_TARGET" });
    expect(harness.rpcCalls).toHaveLength(0);
  });

  it("calls only the audited RPC with the exact target, role, and trimmed reason", async () => {
    const result = await approveOwnerAgent(
      { ok: false, message: "" },
      form(TARGET_ID, "  Approved Nagpur property agent  "),
    );

    expect(result).toEqual({ ok: true, message: "Owner/agent access approved." });
    expect(harness.rpcCalls).toEqual([{ p_target_id: TARGET_ID, p_role: "owner_agent", p_reason: "Approved Nagpur property agent" }]);
    expect(harness.revalidated).toEqual(["/admin/users"]);
  });

  it("returns a sanitized failure when the authoritative RPC refuses the change", async () => {
    harness.rpcError = { code: "42501", message: "private database detail" };
    const result = await approveOwnerAgent({ ok: false, message: "" }, form());
    expect(result).toEqual({ ok: false, code: "FORBIDDEN", message: "The role change was not authorized." });
    expect(JSON.stringify(result)).not.toContain("private database detail");
  });

  it("keeps every module-level export in the use-server file callable", async () => {
    const source = await readFile(
      path.join(process.cwd(), "src/app/actions/moderation.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/export\s+const\s+(?!approveOwnerAgent)/);
  });
});

function moderationForm(intent: string, extras: Record<string, string> = {}) {
  const data = new FormData();
  data.set("intent", intent);
  data.set("revisionId", TARGET_ID);
  data.set("propertyId", "20000000-0000-4000-8000-000000000001");
  for (const [key, value] of Object.entries(extras)) data.set(key, value);
  return data;
}

describe("listing moderation action", () => {
  beforeEach(() => {
    harness.authError = null;
    harness.rpcError = null;
    harness.moderationRpcCalls.length = 0;
    harness.revalidated.length = 0;
  });

  it("rejects invalid identifiers and missing required audit reasons before RPC calls", async () => {
    const invalid = moderationForm("reject", { notes: "" });
    invalid.set("revisionId", "invalid");
    await expect(moderateListing({ ok: false, message: "" }, invalid)).resolves.toMatchObject({ ok: false, code: "VALIDATION" });
    expect(harness.moderationRpcCalls).toHaveLength(0);
  });

  it.each([
    ["approve", {}, "approve_listing", { p_revision_id: TARGET_ID, p_notes: null }],
    ["reject", { notes: "Missing ownership proof" }, "reject_listing", { p_revision_id: TARGET_ID, p_notes: "Missing ownership proof" }],
    ["publish", {}, "publish_listing", { p_revision_id: TARGET_ID }],
    ["archive", {}, "archive_listing", { p_property_id: "20000000-0000-4000-8000-000000000001" }],
    ["restore", {}, "restore_listing", { p_property_id: "20000000-0000-4000-8000-000000000001" }],
    ["badge", { badge: "featured", reason: "Homepage campaign" }, "set_listing_badge", { p_revision_id: TARGET_ID, p_badge: "featured", p_reason: "Homepage campaign" }],
  ])("calls only the existing audited RPC for %s", async (intent, extras, name, args) => {
    const result = await moderateListing({ ok: false, message: "" }, moderationForm(intent, extras));
    expect(result.ok).toBe(true);
    expect(harness.moderationRpcCalls).toEqual([{ name, args }]);
  });

  it("fails closed before RPC execution without an admin session for routine moderation and AAL2 for archive/restore", async () => {
    for (const intent of ["approve", "reject", "publish"] as const) {
      harness.authError = new AuthorizationError("ROLE_REQUIRED");
      await expect(moderateListing({ ok: false, message: "" }, moderationForm(intent))).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
      expect(harness.moderationRpcCalls).toHaveLength(0);
    }
    for (const intent of ["archive", "restore"] as const) {
      harness.authError = new AuthorizationError("MFA_REQUIRED");
      await expect(moderateListing({ ok: false, message: "" }, moderationForm(intent))).resolves.toMatchObject({ ok: false, code: "MFA_REQUIRED" });
      expect(harness.moderationRpcCalls).toHaveLength(0);
    }
  });

  it("revalidates admin inventory, detail, public homepage, public detail, and owner dashboard on archive and restore", async () => {
    for (const intent of ["archive", "restore"] as const) {
      harness.revalidated.length = 0;
      const result = await moderateListing({ ok: false, message: "" }, moderationForm(intent));
      expect(result.ok).toBe(true);
      expect(harness.revalidated).toEqual([
        "/admin/listings",
        `/admin/listings/${TARGET_ID}`,
        "/",
        "/properties/20000000-0000-4000-8000-000000000001",
        "/dashboard/properties",
      ]);
    }
  });

  it("explains clearly when the restore RPC migration has not yet been applied", async () => {
    harness.rpcError = { code: "PGRST202", message: "Could not find the function public.restore_listing" };
    const result = await moderateListing({ ok: false, message: "" }, moderationForm("restore"));
    expect(result).toEqual({
      ok: false,
      code: "RETRYABLE",
      message: "Restoring archived properties requires applying the pending restore migration first.",
    });
  });

  it("sanitizes stale and authorization failures", async () => {
    harness.rpcError = { code: "P0001", message: "SAT12_STALE_REVISION_STATE private" };
    const stale = await moderateListing({ ok: false, message: "" }, moderationForm("approve"));
    expect(stale).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(JSON.stringify(stale)).not.toContain("private");
  });

  describe("permanentlyDeletePropertyAction", () => {
    beforeEach(() => {
      harness.authError = null;
      harness.rpcData = null;
      harness.rpcError = null;
      harness.moderationRpcCalls = [];
      harness.revalidated = [];
    });

    function deleteForm(overrides: Record<string, string> = {}) {
      const data = new FormData();
      Object.entries({
        propertyId: "20000000-0000-4000-8000-000000000001",
        reason: "Fraudulent listing confirmed by admin review.",
        confirmed: "true",
        ...overrides,
      }).forEach(([key, value]) => data.set(key, value));
      return data;
    }

    it("rejects anonymous, ordinary user, owner-agent, and AAL1 admin callers before calling the RPC", async () => {
      for (const code of ["AUTH_REQUIRED", "ROLE_REQUIRED", "MFA_REQUIRED"] as const) {
        harness.authError = new AuthorizationError(code);
        const result = await permanentlyDeletePropertyAction(
          { ok: false, message: "" },
          deleteForm(),
        );
        expect(result.ok).toBe(false);
        expect(harness.moderationRpcCalls).toEqual([]);
      }
    });

    it("validates propertyId, reason, and explicit confirmation server-side", async () => {
      const result = await permanentlyDeletePropertyAction(
        { ok: false, message: "" },
        deleteForm({ confirmed: "false", reason: "no" }),
      );
      expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(result.fieldErrors?.confirmed).toBeDefined();
      expect(result.fieldErrors?.reason).toBeDefined();
      expect(harness.moderationRpcCalls).toEqual([]);
    });

    it("maps legal holds, missing migration, and conflict errors safely", async () => {
      harness.rpcError = { code: "42501", message: "SAT12_LEGAL_HOLD_ACTIVE" };
      await expect(
        permanentlyDeletePropertyAction({ ok: false, message: "" }, deleteForm()),
      ).resolves.toMatchObject({
        ok: false,
        code: "FORBIDDEN",
        message: "This property has an active legal hold and cannot be permanently removed.",
      });

      harness.rpcError = { code: "PGRST202", message: "Could not find the function" };
      await expect(
        permanentlyDeletePropertyAction({ ok: false, message: "" }, deleteForm()),
      ).resolves.toMatchObject({
        ok: false,
        code: "RETRYABLE",
        message: "Permanent property removal requires applying the pending removal migration first.",
      });

      harness.rpcError = { code: "P0001", message: "SAT12_PROPERTY_PERMANENTLY_DELETED" };
      await expect(
        permanentlyDeletePropertyAction({ ok: false, message: "" }, deleteForm()),
      ).resolves.toMatchObject({
        ok: false,
        code: "CONFLICT",
        message: "This property has already been permanently removed.",
      });
    });

    it("revalidates public, agent, and admin paths on hard_deleted and tombstoned outcomes", async () => {
      harness.rpcData = { outcome: "hard_deleted" };
      const hardDeleted = await permanentlyDeletePropertyAction(
        { ok: false, message: "" },
        deleteForm(),
      );
      expect(hardDeleted).toMatchObject({ ok: true, outcome: "hard_deleted" });
      expect(harness.moderationRpcCalls).toEqual([
        {
          name: "permanently_delete_property",
          args: {
            p_property_id: "20000000-0000-4000-8000-000000000001",
            p_reason: "Fraudulent listing confirmed by admin review.",
          },
        },
      ]);
      expect(harness.revalidated).toEqual(
        expect.arrayContaining([
          "/",
          "/properties/20000000-0000-4000-8000-000000000001",
          "/dashboard/properties",
          "/admin/listings",
        ]),
      );

      harness.revalidated = [];
      harness.rpcData = { outcome: "tombstoned" };
      const tombstoned = await permanentlyDeletePropertyAction(
        { ok: false, message: "" },
        deleteForm(),
      );
      expect(tombstoned).toMatchObject({ ok: true, outcome: "tombstoned" });
      expect(harness.revalidated).toContain("/admin/listings");
    });
  });
});
