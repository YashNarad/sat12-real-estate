import { describe, expect, it, vi } from "vitest";
import {
  executePhoneReveal,
  resolvePhoneRevealVisitorHash,
  type PhoneRevealRpcClient,
} from "./contact-reveal";

const PROPERTY_ID = "11111111-1111-4111-8111-111111111111";

describe("phone reveal service", () => {
  it("derives an HMAC visitor hash from trusted Vercel IP without storing or returning raw IP", async () => {
    const headers = new Headers({ "x-vercel-forwarded-for": "93.184.216.34" });
    const hash = await resolvePhoneRevealVisitorHash(headers, null, {
      VERCEL: "1",
      VERCEL_ENV: "production",
      SAT12_RATE_LIMIT_HMAC_KEY: "test-hmac-secret-at-least-16-chars",
    });

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("93.184.216.34");
  });

  it("ignores untrusted x-forwarded-for outside Vercel production and fails closed for anonymous callers", async () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.10" });
    const hash = await resolvePhoneRevealVisitorHash(headers, null, {
      VERCEL_ENV: "preview",
      SAT12_RATE_LIMIT_HMAC_KEY: "test-hmac-secret-at-least-16-chars",
    });

    expect(hash).toBeNull();
  });

  it("returns contact info only for a valid published property", async () => {
    const rpc = vi.fn(async () => ({
      data: [{ contact_name: "Asha Deshmukh", contact_phone: "+919876543210" }],
      error: null,
    }));
    const client: PhoneRevealRpcClient = { rpc };

    const result = await executePhoneReveal({
      propertyId: PROPERTY_ID,
      visitorHash: "a".repeat(64),
      client,
    });

    expect(rpc).toHaveBeenCalledWith("reveal_published_property_contact", {
      p_property_id: PROPERTY_ID,
      p_visitor_hash: "a".repeat(64),
    });
    expect(result).toEqual({
      ok: true,
      status: 200,
      contactName: "Asha Deshmukh",
      contactPhone: "+919876543210",
    });
  });

  it("rejects invalid property IDs before calling Supabase", async () => {
    const rpc = vi.fn();
    const result = await executePhoneReveal({
      propertyId: "not-a-uuid",
      visitorHash: "a".repeat(64),
      client: { rpc },
    });

    expect(rpc).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, status: 400, code: "VALIDATION" });
  });

  it("maps rate-limit and unavailable/unpublished errors safely without exposing phone numbers or DB internals", async () => {
    const rateLimited = await executePhoneReveal({
      propertyId: PROPERTY_ID,
      visitorHash: "a".repeat(64),
      client: {
        rpc: vi.fn(async () => ({
          data: null,
          error: { code: "54000", message: "SAT12_PHONE_REVEAL_RATE_LIMITED +919876543210" },
        })),
      },
    });
    expect(rateLimited).toMatchObject({ ok: false, status: 429, code: "RATE_LIMITED" });
    expect(JSON.stringify(rateLimited)).not.toContain("9876543210");

    const notFound = await executePhoneReveal({
      propertyId: PROPERTY_ID,
      visitorHash: "a".repeat(64),
      client: {
        rpc: vi.fn(async () => ({
          data: null,
          error: { code: "P0002", message: "SAT12_CONTACT_NOT_FOUND" },
        })),
      },
    });
    expect(notFound).toMatchObject({ ok: false, status: 404, code: "NOT_FOUND" });

    const missingRpc = await executePhoneReveal({
      propertyId: PROPERTY_ID,
      visitorHash: "a".repeat(64),
      client: {
        rpc: vi.fn(async () => ({
          data: null,
          error: { code: "PGRST202", message: "schema cache miss" },
        })),
      },
    });
    expect(missingRpc).toMatchObject({ ok: false, status: 503, code: "UNAVAILABLE" });
    expect(JSON.stringify(missingRpc)).not.toContain("PGRST202");
  });
});
