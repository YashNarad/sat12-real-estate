import "server-only";

import { createHmac } from "node:crypto";
import { createVercelTrustedClientIpResolver } from "@/features/enquiries/providers/vercel-trusted-client-ip";
import { isValidIndianMobileE164 } from "./contact";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PhoneRevealResult =
  | { ok: true; status: 200; contactName: string | null; contactPhone: string }
  | {
      ok: false;
      status: 400 | 404 | 429 | 503;
      code: "VALIDATION" | "NOT_FOUND" | "RATE_LIMITED" | "UNAVAILABLE";
      message: string;
    };

export interface PhoneRevealRpcClient {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

/**
 * Derives a privacy-preserving HMAC-SHA256 visitor identifier from a trusted
 * Vercel client IP or server-verified authenticated user ID.
 */
export async function resolvePhoneRevealVisitorHash(
  headers: Headers,
  authUserId: string | null,
  runtime: Readonly<Partial<Record<string, string | undefined>>> = process.env,
): Promise<string | null> {
  const hmacSecret =
    runtime.SAT12_RATE_LIMIT_HMAC_KEY?.trim() ||
    runtime.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!hmacSecret || hmacSecret.length < 16) {
    return null;
  }

  let subject: string | null = null;
  const ipResolver = createVercelTrustedClientIpResolver({
    VERCEL: runtime.VERCEL,
    VERCEL_ENV: runtime.VERCEL_ENV,
  });
  const ipResult = await ipResolver.resolve(headers);
  if (ipResult.status === "trusted") {
    subject = `ip:${ipResult.ip}`;
  } else if (authUserId) {
    subject = `user:${authUserId}`;
  }

  if (!subject) {
    return null;
  }

  return createHmac("sha256", hmacSecret)
    .update(`sat12:phone-reveal:v1:${subject}`)
    .digest("hex");
}

/**
 * Executes the server-side phone reveal RPC and maps errors safely without
 * exposing database internals or phone numbers.
 */
export async function executePhoneReveal(input: {
  propertyId: string;
  visitorHash: string | null;
  client: PhoneRevealRpcClient;
}): Promise<PhoneRevealResult> {
  if (!UUID_PATTERN.test(input.propertyId)) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION",
      message: "Invalid property identifier.",
    };
  }

  if (!input.visitorHash) {
    return {
      ok: false,
      status: 503,
      code: "UNAVAILABLE",
      message: "Contact reveal is temporarily unavailable.",
    };
  }

  try {
    const result = await input.client.rpc("reveal_published_property_contact", {
      p_property_id: input.propertyId,
      p_visitor_hash: input.visitorHash,
    });

    if (result.error) {
      const code = result.error.code ?? "";
      const message = result.error.message ?? "";
      if (code === "54000" || message.includes("SAT12_PHONE_REVEAL_RATE_LIMITED")) {
        return {
          ok: false,
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many phone number requests. Please try again later.",
        };
      }
      if (code === "P0002" || message.includes("SAT12_CONTACT_NOT_FOUND")) {
        return {
          ok: false,
          status: 404,
          code: "NOT_FOUND",
          message: "Contact phone number is not available for this listing.",
        };
      }
      return {
        ok: false,
        status: 503,
        code: "UNAVAILABLE",
        message: "Contact reveal is temporarily unavailable.",
      };
    }

    const row = Array.isArray(result.data)
      ? (result.data[0] as { contact_name?: unknown; contact_phone?: unknown } | undefined)
      : (result.data as { contact_name?: unknown; contact_phone?: unknown } | null);

    const contactPhone = typeof row?.contact_phone === "string" ? row.contact_phone : "";
    if (!isValidIndianMobileE164(contactPhone)) {
      return {
        ok: false,
        status: 404,
        code: "NOT_FOUND",
        message: "Contact phone number is not available for this listing.",
      };
    }

    const contactName =
      typeof row?.contact_name === "string" && row.contact_name.trim().length > 0
        ? row.contact_name.trim()
        : null;

    return {
      ok: true,
      status: 200,
      contactName,
      contactPhone,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "UNAVAILABLE",
      message: "Contact reveal is temporarily unavailable.",
    };
  }
}
