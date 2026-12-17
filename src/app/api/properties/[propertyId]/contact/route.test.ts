import { beforeEach, describe, expect, it, vi } from "vitest";

const PROPERTY_ID = "11111111-1111-4111-8111-111111111111";

const harness = vi.hoisted(() => ({
  offline: false,
  authUserId: null as string | null,
  visitorHash: "a".repeat(64) as string | null,
  rpcResult: {
    data: [{ contact_name: "Asha Deshmukh", contact_phone: "+919876543210" }] as unknown,
    error: null as { code?: string; message?: string } | null,
  },
  serviceRoleThrows: false,
}));

vi.mock("@/lib/supabase/config", () => ({
  isOfflineLocalDev: () => harness.offline,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({
        data: { user: harness.authUserId ? { id: harness.authUserId } : null },
      }),
    },
  })),
}));

vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: vi.fn(() => {
    if (harness.serviceRoleThrows) {
      throw new Error("SAT12_SERVICE_ROLE_KEY_MISSING: secret-key-value");
    }
    return {
      rpc: vi.fn(async () => harness.rpcResult),
    };
  }),
}));

vi.mock("@/features/properties/contact-reveal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/properties/contact-reveal")>();
  return {
    ...actual,
    resolvePhoneRevealVisitorHash: vi.fn(async () => harness.visitorHash),
  };
});

import { POST } from "./route";

function callPost(propertyId: string) {
  return POST(new Request("https://www.sat12.co.in/api/properties/test/contact", { method: "POST" }), {
    params: Promise.resolve({ propertyId }),
  });
}

describe("POST /api/properties/[propertyId]/contact", () => {
  beforeEach(() => {
    harness.offline = false;
    harness.authUserId = null;
    harness.visitorHash = "a".repeat(64);
    harness.serviceRoleThrows = false;
    harness.rpcResult = {
      data: [{ contact_name: "Asha Deshmukh", contact_phone: "+919876543210" }],
      error: null,
    };
  });

  it("returns the contact phone with strict no-store cache headers on success", async () => {
    const response = await callPost(PROPERTY_ID);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private",
    );
    await expect(response.json()).resolves.toEqual({
      ok: true,
      contactName: "Asha Deshmukh",
      contactPhone: "+919876543210",
    });
  });

  it("rejects invalid property UUIDs with 400 and no-store headers", async () => {
    const response = await callPost("not-a-uuid");
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private",
    );
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
  });

  it("returns HTTP 429 with no-store headers when rate limited", async () => {
    harness.rpcResult = {
      data: null,
      error: { code: "54000", message: "SAT12_PHONE_REVEAL_RATE_LIMITED +919876543210" },
    };
    const response = await callPost(PROPERTY_ID);
    const bodyText = await response.text();
    expect(response.status).toBe(429);
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private",
    );
    expect(bodyText).not.toContain("9876543210");
    expect(JSON.parse(bodyText)).toMatchObject({ ok: false, code: "RATE_LIMITED" });
  });

  it("fails safely with 503 when trusted visitor identity is missing", async () => {
    harness.visitorHash = null;
    const response = await callPost(PROPERTY_ID);
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private",
    );
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      code: "UNAVAILABLE",
    });
  });

  it("returns HTTP 503 without leaking internal errors or keys when RPC/service-role is unavailable", async () => {
    harness.rpcResult = {
      data: null,
      error: { code: "PGRST202", message: "Could not find function reveal_published_property_contact" },
    };
    const rpcMissing = await callPost(PROPERTY_ID);
    const rpcBody = await rpcMissing.text();
    expect(rpcMissing.status).toBe(503);
    expect(rpcMissing.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private",
    );
    expect(rpcBody).not.toContain("PGRST202");
    expect(rpcBody).not.toContain("reveal_published_property_contact");

    harness.serviceRoleThrows = true;
    const keyMissing = await callPost(PROPERTY_ID);
    const keyBody = await keyMissing.text();
    expect(keyMissing.status).toBe(503);
    expect(keyMissing.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate, private",
    );
    expect(keyBody).not.toContain("secret-key-value");
    expect(keyBody).not.toContain("SERVICE_ROLE");
  });
});
