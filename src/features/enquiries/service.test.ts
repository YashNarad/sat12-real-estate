import { describe, expect, it, vi } from "vitest";
import { createEnquiryService } from "./service";

const valid = {
  propertyId: "11111111-1111-4111-8111-111111111111", name: "Dev Buyer",
  email: "dev@example.com", phone: "+91 98765 43210",
  message: "Please arrange a viewing this weekend.", website: "",
  consentAccepted: true, consentPolicyVersion: "provisional-v1",
};

function client(error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data: error ? null : "22222222-2222-4222-8222-222222222222", error });
  return { rpc, value: { rpc } };
}

describe("enquiry service", () => {
  it("rejects submission and requires auth when sender ID is omitted or null", async () => {
    const harness = client();
    await expect(
      createEnquiryService(harness.value, { enabled: true }).submit(valid),
    ).resolves.toMatchObject({ ok: false, code: "AUTH_REQUIRED" });
    expect(harness.rpc).not.toHaveBeenCalled();

    await expect(
      createEnquiryService(harness.value, { enabled: true }).submit(valid, null),
    ).resolves.toMatchObject({ ok: false, code: "AUTH_REQUIRED" });
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("submits verified buyer fields with mandatory verified sender ID for authenticated buyers", async () => {
    const harness = client();
    const buyerId = "51000000-0000-4000-8000-000000000003";
    await expect(
      createEnquiryService(harness.value, { enabled: true }).submit(valid, buyerId),
    ).resolves.toMatchObject({ ok: true });
    expect(harness.rpc).toHaveBeenCalledWith("submit_property_enquiry", {
      p_property_id: valid.propertyId,
      p_name: valid.name,
      p_email: valid.email,
      p_phone: valid.phone,
      p_message: valid.message,
      p_sender_id: buyerId,
      p_consent_accepted: true,
      p_consent_policy_version: "provisional-v1",
    });
    expect(JSON.stringify(harness.rpc.mock.calls)).not.toContain("recipient");
  });

  it("fails validation and rejects invalid non-null sender ID without calling RPC", async () => {
    const harness = client();
    await expect(createEnquiryService(harness.value, { enabled: true }).submit(valid, "not-a-uuid")).resolves.toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("fails closed without calling the database while production submission is disabled", async () => {
    const harness = client();
    await expect(createEnquiryService(harness.value, { enabled: false }).submit(valid)).resolves.toMatchObject({ ok: false, code: "BACKEND_UNAVAILABLE" });
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["SAT12_ENQUIRY_CONSENT_REQUIRED", "VALIDATION"],
    ["SAT12_ENQUIRY_PROPERTY_UNAVAILABLE", "PROPERTY_UNAVAILABLE"],
    ["SAT12_ENQUIRY_DUPLICATE", "DUPLICATE"],
    ["SAT12_ENQUIRY_RATE_LIMITED", "RATE_LIMITED"],
    ["SAT12_ENQUIRY_BACKEND_UNAVAILABLE", "BACKEND_UNAVAILABLE"],
    ["SAT12_ENQUIRY_SENDER_REQUIRED", "AUTH_REQUIRED"],
    ["private SQL and identifiers", "SUBMISSION_FAILED"],
  ])("maps database failure safely", async (message, code) => {
    const harness = client({ message });
    const result = await createEnquiryService(harness.value, { enabled: true }).submit(
      valid,
      "51000000-0000-4000-8000-000000000003",
    );
    expect(result).toMatchObject({ ok: false, code });
    expect(JSON.stringify(result)).not.toContain("private SQL");
  });

  it("maps missing RPC signature errors (PGRST202) to BACKEND_UNAVAILABLE without leaking PostgREST details", async () => {
    const harness = client({
      code: "PGRST202",
      message: "Could not find the function public.submit_property_enquiry in schema cache",
    });
    const result = await createEnquiryService(harness.value, { enabled: true }).submit(
      valid,
      "51000000-0000-4000-8000-000000000003",
    );

    expect(result).toEqual({
      ok: false,
      code: "BACKEND_UNAVAILABLE",
      message: "Enquiries are not available yet. No information was stored.",
    });
    expect(JSON.stringify(result)).not.toContain("PGRST202");
    expect(JSON.stringify(result)).not.toContain("schema cache");
  });

  it("updates only an allowed status through the guarded RPC", async () => {
    const harness = client();
    const result = await createEnquiryService(harness.value, { enabled: true }).updateStatus("22222222-2222-4222-8222-222222222222", "closed");
    expect(result).toMatchObject({ ok: true });
    expect(harness.rpc).toHaveBeenCalledWith("update_enquiry_status", { p_enquiry_id: "22222222-2222-4222-8222-222222222222", p_status: "closed" });
  });

  it("rejects invalid IDs and statuses before the database", async () => {
    const harness = client();
    await expect(createEnquiryService(harness.value, { enabled: true }).updateStatus("bad", "spam")).resolves.toMatchObject({ ok: false, code: "VALIDATION" });
    expect(harness.rpc).not.toHaveBeenCalled();
  });

  it("marks or unmarks spam via the AAL2-guarded RPC and handles pending migrations", async () => {
    const harness = client();
    await expect(
      createEnquiryService(harness.value, { enabled: true }).setSpam("22222222-2222-4222-8222-222222222222", true),
    ).resolves.toMatchObject({ ok: true, message: "Enquiry marked as spam." });
    expect(harness.rpc).toHaveBeenCalledWith("set_enquiry_spam", {
      p_enquiry_id: "22222222-2222-4222-8222-222222222222",
      p_is_spam: true,
    });

    const pendingHarness = client({ code: "PGRST202", message: "Could not find the function" });
    await expect(
      createEnquiryService(pendingHarness.value, { enabled: true }).setSpam("22222222-2222-4222-8222-222222222222", false),
    ).resolves.toMatchObject({
      ok: false,
      code: "BACKEND_UNAVAILABLE",
      message: "Spam moderation requires applying the pending Stage 2A enquiry migration first.",
    });
  });

  it("validates and saves follow-up notes via add_enquiry_note RPC and handles pending migrations", async () => {
    const harness = client();
    await expect(
      createEnquiryService(harness.value, { enabled: true }).addNote("22222222-2222-4222-8222-222222222222", " "),
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION" });
    expect(harness.rpc).not.toHaveBeenCalled();

    await expect(
      createEnquiryService(harness.value, { enabled: true }).addNote(
        "22222222-2222-4222-8222-222222222222",
        "Called buyer and confirmed site visit.",
      ),
    ).resolves.toMatchObject({ ok: true, message: "Follow-up note saved." });
    expect(harness.rpc).toHaveBeenCalledWith("add_enquiry_note", {
      p_enquiry_id: "22222222-2222-4222-8222-222222222222",
      p_note: "Called buyer and confirmed site visit.",
    });

    const pendingHarness = client({ code: "PGRST202", message: "Could not find the function" });
    await expect(
      createEnquiryService(pendingHarness.value, { enabled: true }).addNote(
        "22222222-2222-4222-8222-222222222222",
        "Follow-up note",
      ),
    ).resolves.toMatchObject({
      ok: false,
      code: "BACKEND_UNAVAILABLE",
      message: "Follow-up notes require applying the pending Stage 2B.2 migration first.",
    });
  });
});
