import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  rpc: vi.fn(),
  createEnquiryServiceClient: vi.fn(),
  headers: vi.fn(async () => new Headers()),
  resolver: {
    resolve: vi.fn(
      async () =>
        ({ status: "trusted" as const, ip: "198.51.100.10" }) as import(
        "@/features/enquiries/abuse-protection"
        ).TrustedClientIpResult,
    ),
  },
  keyDeriver: { derive: vi.fn(async () => ({ status: "derived" as const, key: "opaque-key" })) },
  limiter: {
    consume: vi.fn(
      async () =>
        ({ status: "allowed" as const }) as import(
        "@/features/enquiries/abuse-protection"
        ).DistributedRateLimitResult,
    ),
  },
  metrics: { record: vi.fn(async () => undefined) },
  revalidatePath: vi.fn(),
  sessionResult: { status: "anonymous" as const } as import("@/features/auth/authorization").BuyerSessionResult,
  user: null as { id: string; role: "user" | "owner_agent" | "admin"; aal: "aal1" | "aal2"; mfaVerifiedAt: number | null } | null,
}));

vi.mock("@/lib/supabase/server", () => ({ createServerClient: vi.fn(async () => ({ rpc: harness.rpc })) }));
vi.mock("@/lib/supabase/service-role", () => ({
  createEnquiryServiceClient: harness.createEnquiryServiceClient,
}));
vi.mock("next/headers", () => ({ headers: harness.headers }));
vi.mock("@/features/auth/authorization", () => {
  class AuthorizationError extends Error {
    constructor(public readonly code: string = "AUTH_REQUIRED") {
      super(code);
      this.name = "AuthorizationError";
    }
  }
  return {
    AuthorizationError,
    requireUser: vi.fn(async () => {
      if (!harness.user) throw new AuthorizationError("AUTH_REQUIRED");
      return harness.user;
    }),
    requireAal2Admin: vi.fn(async () => {
      if (!harness.user) throw new AuthorizationError("AUTH_REQUIRED");
      if (harness.user.role !== "admin") throw new AuthorizationError("ROLE_REQUIRED");
      if (harness.user.aal !== "aal2" || harness.user.mfaVerifiedAt === null) {
        throw new AuthorizationError("MFA_REQUIRED");
      }
      return harness.user;
    }),
    resolveBuyerSession: vi.fn(async () => harness.sessionResult),
    hasRecentMfa: vi.fn((principal) => principal.aal === "aal2" && principal.mfaVerifiedAt !== null),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: harness.revalidatePath }));

import type { EnquiryAbuseDependencies } from "@/features/enquiries/abuse-protection";
import { executeCreateEnquiryAction } from "@/features/enquiries/action-core";
import {
  addEnquiryNoteAction,
  createEnquiryAction,
  setEnquirySpamAction,
  updateEnquiryStatusAction,
} from "./enquiries";

function form(overrides: Record<string, string> = {}) {
  const data = new FormData();
  Object.entries({
    propertyId: "11111111-1111-4111-8111-111111111111",
    name: "Dev Buyer",
    email: "dev@example.com",
    phone: "",
    message: "Please arrange a viewing this weekend.",
    website: "",
    consent: "on",
    ...overrides,
  }).forEach(([key, value]) => data.set(key, value));
  return data;
}

function testDependencies(): EnquiryAbuseDependencies {
  return {
    resolver: harness.resolver,
    keyDeriver: harness.keyDeriver,
    limiter: harness.limiter,
    metrics: harness.metrics,
  };
}

describe("enquiry actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.sessionResult = { status: "anonymous" };
    harness.user = null;
    harness.createEnquiryServiceClient.mockReturnValue({ rpc: harness.rpc });
    process.env.SAT12_ENQUIRIES_ENABLED = "true";
  });

  it("fails closed before Supabase when production abuse protection is unconfigured", async () => {
    await expect(
      createEnquiryAction({ ok: false, code: "VALIDATION", message: "" }, form()),
    ).resolves.toMatchObject({
      ok: false,
      code: "BACKEND_UNAVAILABLE",
    });
    expect(harness.headers).toHaveBeenCalledTimes(1);
    expect(harness.createEnquiryServiceClient).not.toHaveBeenCalled();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("reports the backend disabled without reading headers, session, or persisting buyer information", async () => {
    delete process.env.SAT12_ENQUIRIES_ENABLED;
    await expect(
      createEnquiryAction({ ok: false, code: "VALIDATION", message: "" }, form()),
    ).resolves.toMatchObject({ ok: false, code: "BACKEND_UNAVAILABLE" });
    expect(harness.headers).not.toHaveBeenCalled();
    expect(harness.createEnquiryServiceClient).not.toHaveBeenCalled();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when IP resolution is untrusted without calling service RPC", async () => {
    harness.resolver.resolve.mockResolvedValueOnce({ status: "invalid", reason: "untrusted-source" });
    await expect(
      executeCreateEnquiryAction(
        { ok: false, code: "VALIDATION", message: "" },
        form(),
        { dependencies: testDependencies() },
      ),
    ).resolves.toMatchObject({ ok: false, code: "BACKEND_UNAVAILABLE" });
    expect(harness.limiter.consume).not.toHaveBeenCalled();
    expect(harness.createEnquiryServiceClient).not.toHaveBeenCalled();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when rate limited without calling service RPC", async () => {
    harness.limiter.consume.mockResolvedValueOnce({
      status: "limited",
    });
    await expect(
      executeCreateEnquiryAction(
        { ok: false, code: "VALIDATION", message: "" },
        form(),
        { dependencies: testDependencies() },
      ),
    ).resolves.toMatchObject({ ok: false, code: "RATE_LIMITED" });
    expect(harness.createEnquiryServiceClient).not.toHaveBeenCalled();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("stops anonymous visitors and requires sign in with AUTH_REQUIRED message without calling RPC", async () => {
    harness.sessionResult = { status: "anonymous" };

    await expect(
      executeCreateEnquiryAction(
        { ok: false, code: "VALIDATION", message: "" },
        form(),
        { dependencies: testDependencies() },
      ),
    ).resolves.toMatchObject({
      ok: false,
      code: "AUTH_REQUIRED",
      message: "Please sign in to send a property enquiry.",
    });
    expect(harness.limiter.consume).toHaveBeenCalledTimes(1);
    expect(harness.createEnquiryServiceClient).not.toHaveBeenCalled();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("preserves authenticated buyer sender_id when submitted by a signed-in buyer", async () => {
    const buyerId = "51000000-0000-4000-8000-000000000003";
    harness.sessionResult = { status: "authenticated", id: buyerId };
    harness.rpc.mockResolvedValueOnce({
      data: "33333333-3333-4333-8333-333333333333",
      error: null,
    });

    await expect(
      executeCreateEnquiryAction(
        { ok: false, code: "VALIDATION", message: "" },
        form(),
        { dependencies: testDependencies() },
      ),
    ).resolves.toMatchObject({ ok: true, code: "SUCCESS" });
    expect(harness.limiter.consume).toHaveBeenCalledTimes(1);
    expect(harness.createEnquiryServiceClient).toHaveBeenCalledTimes(1);
    expect(harness.rpc).toHaveBeenCalledWith("submit_property_enquiry", {
      p_property_id: "11111111-1111-4111-8111-111111111111",
      p_name: "Dev Buyer",
      p_email: "dev@example.com",
      p_phone: "",
      p_message: "Please arrange a viewing this weekend.",
      p_sender_id: buyerId,
      p_consent_accepted: true,
      p_consent_policy_version: "provisional-v1",
    });
  });

  it("fails closed without creating an enquiry or calling RPC when session verification fails", async () => {
    // A failed session verification (e.g. corrupt token, expired session, banned user) must NEVER create an anonymous enquiry
    harness.sessionResult = { status: "failed", code: "AUTH_REQUIRED" };

    await expect(
      executeCreateEnquiryAction(
        { ok: false, code: "VALIDATION", message: "" },
        form(),
        { dependencies: testDependencies() },
      ),
    ).resolves.toMatchObject({ ok: false, code: "SUBMISSION_FAILED" });

    expect(harness.createEnquiryServiceClient).not.toHaveBeenCalled();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("strictly ignores untrusted client-supplied senderId in formData", async () => {
    const buyerId = "51000000-0000-4000-8000-000000000003";
    harness.sessionResult = { status: "authenticated", id: buyerId };
    harness.rpc.mockResolvedValueOnce({
      data: "33333333-3333-4333-8333-333333333333",
      error: null,
    });

    // Untrusted client attempts to inject another user's UUID via form data
    const untrustedForm = form({
      senderId: "51999999-0000-4000-8000-000000000099",
      sender_id: "51999999-0000-4000-8000-000000000099",
    });

    await expect(
      executeCreateEnquiryAction(
        { ok: false, code: "VALIDATION", message: "" },
        untrustedForm,
        { dependencies: testDependencies() },
      ),
    ).resolves.toMatchObject({ ok: true, code: "SUCCESS" });

    // The RPC receives the server-verified buyer ID, NOT the form injection
    expect(harness.rpc).toHaveBeenCalledWith("submit_property_enquiry", expect.objectContaining({
      p_sender_id: buyerId,
    }));
  });

  it("does not retry or refund after a downstream RPC failure", async () => {
    harness.sessionResult = {
      status: "authenticated",
      id: "51000000-0000-4000-8000-000000000003",
    };
    harness.rpc.mockResolvedValueOnce({ data: null, error: { message: "provider failure" } });

    await expect(
      executeCreateEnquiryAction(
        { ok: false, code: "VALIDATION", message: "" },
        form(),
        { dependencies: testDependencies() },
      ),
    ).resolves.toMatchObject({ ok: false, code: "SUBMISSION_FAILED" });
    expect(harness.limiter.consume).toHaveBeenCalledTimes(1);
    expect(harness.rpc).toHaveBeenCalledTimes(1);
  });

  it("strictly forbids injected test dependencies in production environments", async () => {
    const originalEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      await expect(
        executeCreateEnquiryAction(
          { ok: false, code: "VALIDATION", message: "" },
          form(),
          { dependencies: testDependencies() },
        ),
      ).rejects.toThrow("SAT12_ENQUIRY_INJECTED_DEPENDENCIES_FORBIDDEN_IN_PRODUCTION");
      expect(harness.rpc).not.toHaveBeenCalled();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
    }
  });

  it("exports createEnquiryAction with exactly two production arguments and delegates to executeCreateEnquiryAction", async () => {
    expect(createEnquiryAction.length).toBe(2);
    // When invoked without overrides, it uses the production flow (e.g. unconfigured dependencies fail closed)
    await expect(
      createEnquiryAction({ ok: false, code: "VALIDATION", message: "" }, form()),
    ).resolves.toMatchObject({ ok: false, code: "BACKEND_UNAVAILABLE" });
  });

  it("strictly prevents caller-controlled overrides or clients from being accepted or forwarded", async () => {
    expect(createEnquiryAction.length).toBe(2);

    const maliciousClient = { rpc: vi.fn() };
    const maliciousOverrides = {
      dependencies: testDependencies(),
      client: maliciousClient,
    };

    // Caller attempts to pass overrides as extra arguments to the production action
    const untypedAction = createEnquiryAction as unknown as (
      state: import("@/features/enquiries/service").EnquiryResult,
      formData: FormData,
      ...extra: unknown[]
    ) => Promise<import("@/features/enquiries/service").EnquiryResult>;

    const result = await untypedAction(
      { ok: false, code: "VALIDATION", message: "" },
      form(),
      maliciousOverrides,
      maliciousOverrides.dependencies,
      maliciousClient,
    );

    // The action executes with standard unconfigured production dependencies and fails closed
    expect(result).toMatchObject({ ok: false, code: "BACKEND_UNAVAILABLE" });
    expect(maliciousClient.rpc).not.toHaveBeenCalled();
    expect(harness.limiter.consume).not.toHaveBeenCalled();
    expect(harness.createEnquiryServiceClient).not.toHaveBeenCalled();
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("requires an owner role again inside the status action", async () => {
    harness.user = { id: "51000000-0000-4000-8000-000000000003", role: "user", aal: "aal1", mfaVerifiedAt: null };
    const data = new FormData();
    data.set("enquiryId", "22222222-2222-4222-8222-222222222222");
    data.set("status", "closed");
    await expect(
      updateEnquiryStatusAction({ ok: false, code: "VALIDATION", message: "" }, data),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("allows an administrator without MFA to update status", async () => {
    harness.user = { id: "51000000-0000-4000-8000-000000000004", role: "admin", aal: "aal1", mfaVerifiedAt: null };
    harness.rpc.mockResolvedValue({ data: "22222222-2222-4222-8222-222222222222", error: null });
    const data = new FormData();
    data.set("enquiryId", "22222222-2222-4222-8222-222222222222");
    data.set("status", "closed");
    await expect(
      updateEnquiryStatusAction({ ok: false, code: "VALIDATION", message: "" }, data),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.rpc).toHaveBeenCalledTimes(1);
  });

  it("allows an AAL2 administrator to use the audited status RPC", async () => {
    harness.user = { id: "51000000-0000-4000-8000-000000000004", role: "admin", aal: "aal2", mfaVerifiedAt: Math.floor(Date.now() / 1000) };
    harness.rpc.mockResolvedValue({ data: "22222222-2222-4222-8222-222222222222", error: null });
    const data = new FormData();
    data.set("enquiryId", "22222222-2222-4222-8222-222222222222");
    data.set("status", "contacted");
    await expect(
      updateEnquiryStatusAction({ ok: false, code: "VALIDATION", message: "" }, data),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.rpc).toHaveBeenCalledTimes(1);
    expect(harness.revalidatePath).toHaveBeenCalledWith("/dashboard/enquiries");
    expect(harness.revalidatePath).toHaveBeenCalledWith("/admin/enquiries");
  });

  it("restricts spam moderation to AAL2 administrators and revalidates both enquiry dashboards", async () => {
    const data = new FormData();
    data.set("enquiryId", "22222222-2222-4222-8222-222222222222");
    data.set("isSpam", "true");

    harness.user = {
      id: "51000000-0000-4000-8000-000000000004",
      role: "admin",
      aal: "aal1",
      mfaVerifiedAt: null,
    };
    await expect(
      setEnquirySpamAction({ ok: false, code: "VALIDATION", message: "" }, data),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(harness.rpc).not.toHaveBeenCalled();

    harness.user = {
      id: "51000000-0000-4000-8000-000000000004",
      role: "admin",
      aal: "aal2",
      mfaVerifiedAt: Math.floor(Date.now() / 1000),
    };
    harness.rpc.mockResolvedValueOnce({ data: { id: "22222222-2222-4222-8222-222222222222" }, error: null });

    await expect(
      setEnquirySpamAction({ ok: false, code: "VALIDATION", message: "" }, data),
    ).resolves.toMatchObject({ ok: true, message: "Enquiry marked as spam." });
    expect(harness.rpc).toHaveBeenCalledWith("set_enquiry_spam", {
      p_enquiry_id: "22222222-2222-4222-8222-222222222222",
      p_is_spam: true,
    });
    expect(harness.revalidatePath).toHaveBeenCalledWith("/dashboard/enquiries");
    expect(harness.revalidatePath).toHaveBeenCalledWith("/admin/enquiries");
  });

  it("restricts follow-up note creation to owner_agents or admins and revalidates both pages", async () => {
    const data = new FormData();
    data.set("enquiryId", "22222222-2222-4222-8222-222222222222");
    data.set("note", "Called buyer, site visit set for Friday.");

    harness.user = {
      id: "51000000-0000-4000-8000-000000000003",
      role: "user",
      aal: "aal1",
      mfaVerifiedAt: null,
    };
    await expect(
      addEnquiryNoteAction({ ok: false, code: "VALIDATION", message: "" }, data),
    ).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(harness.rpc).not.toHaveBeenCalled();

    harness.user = {
      id: "51000000-0000-4000-8000-000000000002",
      role: "owner_agent",
      aal: "aal1",
      mfaVerifiedAt: null,
    };
    harness.rpc.mockResolvedValueOnce({ data: { id: "note-1" }, error: null });
    await expect(
      addEnquiryNoteAction({ ok: false, code: "VALIDATION", message: "" }, data),
    ).resolves.toMatchObject({ ok: true, message: "Follow-up note saved." });
    expect(harness.rpc).toHaveBeenCalledWith("add_enquiry_note", {
      p_enquiry_id: "22222222-2222-4222-8222-222222222222",
      p_note: "Called buyer, site visit set for Friday.",
    });
    expect(harness.revalidatePath).toHaveBeenCalledWith("/dashboard/enquiries");
    expect(harness.revalidatePath).toHaveBeenCalledWith("/admin/enquiries");
  });
});
