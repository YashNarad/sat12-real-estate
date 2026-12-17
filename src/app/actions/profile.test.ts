import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/features/auth/authorization";

const harness = vi.hoisted(() => ({
  offline: false,
  authError: null as Error | null,
  updateCalls: [] as Array<{ payload: Record<string, unknown>; id: string }>,
  updateError: null as { message: string } | null,
  revalidated: [] as string[],
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn((path: string) => harness.revalidated.push(path)),
}));

vi.mock("@/lib/supabase/config", () => ({
  isOfflineLocalDev: () => harness.offline,
}));

vi.mock("@/features/auth/authorization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/auth/authorization")>();
  return {
    ...actual,
    requireUser: vi.fn(async () => {
      if (harness.authError) throw harness.authError;
      return { id: "agent-1", role: "owner_agent", aal: "aal1" };
    }),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(async () => ({
    from: () => ({
      update: (payload: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          harness.updateCalls.push({ payload, id });
          return { error: harness.updateError };
        },
      }),
    }),
  })),
}));

import { updateProfileContactAction } from "./profile";

function makeForm(fullName: string, phone: string) {
  const fd = new FormData();
  fd.set("fullName", fullName);
  fd.set("phone", phone);
  return fd;
}

describe("updateProfileContactAction", () => {
  beforeEach(() => {
    harness.offline = false;
    harness.authError = null;
    harness.updateCalls.length = 0;
    harness.updateError = null;
    harness.revalidated.length = 0;
  });

  it("normalizes Indian mobile and saves contact details to the authenticated user's profile", async () => {
    const result = await updateProfileContactAction(
      { ok: false, code: "VALIDATION", message: "" },
      makeForm("  Asha Deshmukh  ", "98765 43210"),
    );

    expect(result).toMatchObject({
      ok: true,
      data: { fullName: "Asha Deshmukh", phone: "+919876543210" },
    });
    expect(harness.updateCalls).toEqual([
      {
        id: "agent-1",
        payload: { full_name: "Asha Deshmukh", phone: "+919876543210" },
      },
    ]);
    expect(harness.revalidated).toEqual([
      "/account",
      "/dashboard/properties",
      "/dashboard/properties/new",
    ]);
  });

  it("rejects invalid contact name or Indian mobile number before touching Supabase", async () => {
    const result = await updateProfileContactAction(
      { ok: false, code: "VALIDATION", message: "" },
      makeForm("A", "5123456789"),
    );

    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ code: "VALIDATION" });
    expect(harness.updateCalls).toHaveLength(0);
  });

  it("requires authentication and blocks offline local mode", async () => {
    harness.authError = new AuthorizationError("AUTH_REQUIRED");
    const unauth = await updateProfileContactAction(
      { ok: false, code: "VALIDATION", message: "" },
      makeForm("Asha Deshmukh", "9876543210"),
    );
    expect(unauth).toMatchObject({ ok: false, code: "AUTH_REQUIRED" });

    harness.authError = null;
    harness.offline = true;
    const offline = await updateProfileContactAction(
      { ok: false, code: "VALIDATION", message: "" },
      makeForm("Asha Deshmukh", "9876543210"),
    );
    expect(offline).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});
