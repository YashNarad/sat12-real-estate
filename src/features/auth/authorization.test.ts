import { describe, expect, it, vi } from "vitest";

import {
  AuthorizationError,
  hasRecentMfa,
  requireAal2Admin,
  requireAdmin,
  requireRole,
  requireUser,
  resolveBuyerSession,
  safeReturnPath,
} from "./authorization";

type Role = "user" | "owner_agent" | "admin";

function client(input?: {
  claims?: Record<string, unknown> | null;
  omitClaims?: boolean;
  noClaimsData?: boolean;
  claimsError?: Error;
  userError?: Error;
  userId?: string;
  role?: Role;
  profileError?: Error;
}) {
  const defaultUserId = "10000000-0000-4000-8000-000000000001";
  const single = vi.fn(async () => ({
    data: input?.profileError ? null : { role: input?.role ?? "user", full_name: "Test User" },
    error: input?.profileError ?? null,
  }));
  const eq = vi.fn(() => ({ single }));
  const select = vi.fn(() => ({ eq }));
  return {
    auth: {
      getClaims: vi.fn(async () => ({
        data: input?.claimsError || input?.noClaimsData
          ? null
          : input?.omitClaims
            ? { claims: undefined }
            : {
                claims:
                  input?.claims === null
                    ? null
                    : (input?.claims ?? {
                        sub: "10000000-0000-4000-8000-000000000001",
                        email: "user@example.test",
                        aal: "aal1",
                        exp: Math.floor(Date.now() / 1000) + 3600,
                      }),
              },
        error: input?.claimsError ?? null,
      })),
      getUser: vi.fn(async () => ({
        data: input?.userError
          ? { user: null }
          : {
            user: {
              id: input?.userId ?? defaultUserId,
              email: "user@example.test",
            },
          },
        error: input?.userError ?? null,
      })),
    },
    from: vi.fn(() => ({ select })),
  };
}

describe("verified authorization", () => {
  it("returns a verified regular user and owner/agent", async () => {
    await expect(requireUser({ client: client({ role: "user" }) })).resolves.toMatchObject({
      role: "user",
      aal: "aal1",
    });
    await expect(
      requireRole(["owner_agent"], { client: client({ role: "owner_agent" }) }),
    ).resolves.toMatchObject({ role: "owner_agent" });
  });

  it("does not trust session-shaped data when verified claims are absent", async () => {
    await expect(
      requireUser({
        client: client({ claims: {} }),
        session: { user: { id: "spoofed" }, role: "admin" },
      }),
    ).rejects.toEqual(new AuthorizationError("AUTH_REQUIRED"));
  });

  it.each([
    ["expired", { exp: Math.floor(Date.now() / 1000) - 1 }],
    ["missing subject", { exp: Math.floor(Date.now() / 1000) + 3600 }],
  ])("rejects %s claims", async (_label, claims) => {
    await expect(requireUser({ client: client({ claims }) })).rejects.toMatchObject({
      code: "AUTH_REQUIRED",
    });
  });

  it("rejects invalid Auth identities when claim verification fails", async () => {
    await expect(
      requireUser({ client: client({ claimsError: new Error("User banned") }) }),
    ).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("rejects a disabled or banned identity even when cached claims remain valid", async () => {
    await expect(
      requireUser({ client: client({ userError: new Error("User banned") }) }),
    ).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("rejects an Auth user whose server-verified identity differs from the claims subject", async () => {
    await expect(
      requireUser({ client: client({ userId: "20000000-0000-4000-8000-000000000002" }) }),
    ).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("rejects a missing authoritative profile", async () => {
    await expect(
      requireUser({ client: client({ profileError: new Error("not found") }) }),
    ).rejects.toMatchObject({ code: "PROFILE_REQUIRED" });
  });

  it("allows role-based admin access without mandatory MFA via requireAdmin, while requireAal2Admin enforces recent MFA", async () => {
    await expect(requireAdmin({ client: client({ role: "admin" }) })).resolves.toMatchObject({
      role: "admin",
      aal: "aal1",
    });
    await expect(requireAal2Admin({ client: client({ role: "admin" }) })).rejects.toMatchObject({
      code: "MFA_REQUIRED",
    });
    await expect(
      requireAal2Admin({
        client: client({
          role: "admin",
          claims: {
            sub: "10000000-0000-4000-8000-000000000001",
            aal: "aal2",
            amr: [{ method: "mfa/totp", timestamp: Math.floor(Date.now() / 1000) - 30 }],
            exp: Math.floor(Date.now() / 1000) + 3600,
          },
        }),
      }),
    ).resolves.toMatchObject({ role: "admin", aal: "aal2" });
    await expect(
      requireAal2Admin({
        client: client({
          role: "owner_agent",
          claims: {
            sub: "10000000-0000-4000-8000-000000000001",
            aal: "aal2",
            exp: Math.floor(Date.now() / 1000) + 3600,
          },
        }),
      }),
    ).rejects.toMatchObject({ code: "ROLE_REQUIRED" });
  });

  it("checks recent server-verified TOTP event via hasRecentMfa helper", () => {
    const now = Math.floor(Date.now() / 1000);
    expect(
      hasRecentMfa(
        {
          id: "10000000-0000-4000-8000-000000000001",
          email: "admin@example.test",
          fullName: "Admin User",
          role: "admin",
          aal: "aal2",
          mfaVerifiedAt: now - 30,
        },
        now,
      ),
    ).toBe(true);

    expect(
      hasRecentMfa(
        {
          id: "10000000-0000-4000-8000-000000000001",
          email: "admin@example.test",
          fullName: "Admin User",
          role: "admin",
          aal: "aal1",
          mfaVerifiedAt: null,
        },
        now,
      ),
    ).toBe(false);

    expect(
      hasRecentMfa(
        {
          id: "10000000-0000-4000-8000-000000000001",
          email: "admin@example.test",
          fullName: "Admin User",
          role: "admin",
          aal: "aal2",
          mfaVerifiedAt: now - 16 * 60,
        },
        now,
      ),
    ).toBe(false);
  });
});

describe("safe return paths", () => {
  it.each(["https://evil.example", "//evil.example", "javascript:alert(1)", "/\\evil"])(
    "rejects external or malformed return path %s",
    (value) => expect(safeReturnPath(value)).toBe("/"),
  );

  it("keeps a relative SAT12 return path", () => {
    expect(safeReturnPath("/dashboard/properties?status=draft")).toBe(
      "/dashboard/properties?status=draft",
    );
  });
});

describe("resolveBuyerSession", () => {
  it("treats a visitor with no claims (undefined or null) as anonymous", async () => {
    await expect(
      resolveBuyerSession({ client: client({ omitClaims: true }) }),
    ).resolves.toEqual({ status: "anonymous" });

    await expect(
      resolveBuyerSession({ client: client({ claims: null }) }),
    ).resolves.toEqual({ status: "anonymous" });

    await expect(
      resolveBuyerSession({ client: client({ noClaimsData: true }) }),
    ).resolves.toEqual({ status: "anonymous" });
  });

  it("fails closed when claims object is empty ({})", async () => {
    await expect(
      resolveBuyerSession({ client: client({ claims: {} }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });
  });

  it("fails closed when sub is missing or invalid (empty or non-string)", async () => {
    const validExp = Math.floor(Date.now() / 1000) + 3600;

    await expect(
      resolveBuyerSession({ client: client({ claims: { exp: validExp } }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });

    await expect(
      resolveBuyerSession({ client: client({ claims: { sub: "", exp: validExp } }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });

    await expect(
      resolveBuyerSession({ client: client({ claims: { sub: 12345, exp: validExp } }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });
  });

  it("fails closed when sub is not a valid UUID", async () => {
    const validExp = Math.floor(Date.now() / 1000) + 3600;

    await expect(
      resolveBuyerSession({ client: client({ claims: { sub: "not-a-uuid", exp: validExp } }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });

    await expect(
      resolveBuyerSession({
        client: client({
          claims: { sub: "10000000-0000-0000-0000-000000000000-extra", exp: validExp },
        }),
      }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });
  });

  it("fails closed when exp is missing or invalid (non-numeric or NaN)", async () => {
    const validSub = "10000000-0000-4000-8000-000000000001";

    await expect(
      resolveBuyerSession({ client: client({ claims: { sub: validSub } }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });

    await expect(
      resolveBuyerSession({ client: client({ claims: { sub: validSub, exp: "2099-01-01" } }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });

    await expect(
      resolveBuyerSession({ client: client({ claims: { sub: validSub, exp: Number.NaN } }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });
  });

  it("fails closed when session token is expired", async () => {
    await expect(
      resolveBuyerSession({
        client: client({
          claims: {
            sub: "10000000-0000-4000-8000-000000000001",
            exp: Math.floor(Date.now() / 1000) - 10,
          },
        }),
      }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });
  });

  it("returns authenticated status and buyer id for verified active session", async () => {
    const buyerId = "10000000-0000-4000-8000-000000000001";
    await expect(
      resolveBuyerSession({ client: client({ userId: buyerId }) }),
    ).resolves.toEqual({ status: "authenticated", id: buyerId });
  });

  it("fails closed when auth server rejects user or user ID mismatches", async () => {
    await expect(
      resolveBuyerSession({ client: client({ userError: new Error("user disabled") }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });

    // ID mismatch: token claims say user A, auth server reports user B
    await expect(
      resolveBuyerSession({
        client: client({
          claims: {
            sub: "10000000-0000-4000-8000-000000000001",
            exp: Math.floor(Date.now() / 1000) + 3600,
          },
          userId: "20000000-0000-4000-8000-000000000002",
        }),
      }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });
  });

  it("fails closed when profile is missing or lookup fails", async () => {
    await expect(
      resolveBuyerSession({ client: client({ profileError: new Error("profile missing") }) }),
    ).resolves.toEqual({ status: "failed", code: "PROFILE_REQUIRED" });
  });

  it("fails closed when claims verification returns error", async () => {
    await expect(
      resolveBuyerSession({ client: client({ claimsError: new Error("corrupt jwt") }) }),
    ).resolves.toEqual({ status: "failed", code: "AUTH_REQUIRED" });
  });
});
