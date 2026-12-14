import "server-only";
import { z } from "zod";
import {
  enquiryInputSchema,
  enquiryNoteSchema,
  enquiryStatusSchema,
  type EnquiryInput,
} from "./schema";

export type EnquiryResult = {
  ok: boolean;
  code:
    | "SUCCESS"
    | "VALIDATION"
    | "PROPERTY_UNAVAILABLE"
    | "DUPLICATE"
    | "RATE_LIMITED"
    | "BACKEND_UNAVAILABLE"
    | "FORBIDDEN"
    | "SUBMISSION_FAILED"
    | "AUTH_REQUIRED";
  message: string;
  fieldErrors?: Record<string, string[]>;
};

interface EnquiryClient {
  rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

const messages: Record<EnquiryResult["code"], string> = {
  SUCCESS: "Your enquiry was sent securely.",
  VALIDATION: "Check the highlighted fields.",
  PROPERTY_UNAVAILABLE: "This property is no longer accepting enquiries.",
  DUPLICATE: "This enquiry was already received recently.",
  RATE_LIMITED: "Too many enquiries were sent recently. Please try again later.",
  BACKEND_UNAVAILABLE: "Enquiries are not available yet. No information was stored.",
  FORBIDDEN: "You cannot update this enquiry.",
  SUBMISSION_FAILED: "We could not process the enquiry. No success was assumed.",
  AUTH_REQUIRED: "Please sign in to send a property enquiry.",
};

function failure(code: EnquiryResult["code"], fieldErrors?: Record<string, string[]>): EnquiryResult {
  return { ok: false, code, message: messages[code], ...(fieldErrors ? { fieldErrors } : {}) };
}

function classify(error: { code?: string; message?: string } | null): EnquiryResult {
  const value = error?.message ?? "";
  if (value.includes("SAT12_ENQUIRY_CONSENT_REQUIRED") || value.includes("SAT12_ENQUIRY_NOTE_INVALID")) {
    return failure("VALIDATION");
  }
  if (value.includes("SAT12_ENQUIRY_PROPERTY_UNAVAILABLE")) return failure("PROPERTY_UNAVAILABLE");
  if (value.includes("SAT12_ENQUIRY_DUPLICATE")) return failure("DUPLICATE");
  if (value.includes("SAT12_ENQUIRY_RATE_LIMITED")) return failure("RATE_LIMITED");
  if (error?.code === "PGRST202" || value.includes("SAT12_ENQUIRY_BACKEND_UNAVAILABLE")) {
    return failure("BACKEND_UNAVAILABLE");
  }
  if (value.includes("SAT12_ENQUIRY_SENDER_REQUIRED")) return failure("AUTH_REQUIRED");
  if (
    value.includes("SAT12_ENQUIRY_FORBIDDEN") ||
    value.includes("SAT12_AUTH_REQUIRED") ||
    value.includes("SAT12_AAL2_ADMIN_REQUIRED") ||
    error?.code === "42501"
  ) {
    return failure("FORBIDDEN");
  }
  return failure("SUBMISSION_FAILED");
}

export function createEnquiryService(client: EnquiryClient, options: { enabled: boolean }) {
  return {
    async submit(input: EnquiryInput, senderId?: string | null): Promise<EnquiryResult> {
      const parsed = enquiryInputSchema.safeParse(input);
      if (!parsed.success) return failure("VALIDATION", parsed.error.flatten().fieldErrors as Record<string, string[]>);
      if (!options.enabled) return failure("BACKEND_UNAVAILABLE");
      if (senderId === null || senderId === undefined) {
        return failure("AUTH_REQUIRED");
      }
      if (typeof senderId !== "string" || !z.string().uuid().safeParse(senderId).success) {
        return failure("VALIDATION");
      }
      const { propertyId, name, email, phone, message, consentAccepted, consentPolicyVersion } = parsed.data;
      const { data, error } = await client.rpc("submit_property_enquiry", {
        p_property_id: propertyId,
        p_name: name,
        p_email: email,
        p_phone: phone,
        p_message: message,
        p_sender_id: senderId,
        p_consent_accepted: consentAccepted,
        p_consent_policy_version: consentPolicyVersion,
      });
      if (error || typeof data !== "string" || !z.string().uuid().safeParse(data).success) return classify(error);
      return { ok: true, code: "SUCCESS", message: messages.SUCCESS };
    },
    async updateStatus(enquiryId: string, status: unknown): Promise<EnquiryResult> {
      const parsed = z.object({ enquiryId: z.string().uuid(), status: enquiryStatusSchema }).safeParse({ enquiryId, status });
      if (!parsed.success) return failure("VALIDATION");
      const { error } = await client.rpc("update_enquiry_status", { p_enquiry_id: parsed.data.enquiryId, p_status: parsed.data.status });
      if (error) return classify(error);
      return { ok: true, code: "SUCCESS", message: "Enquiry status updated." };
    },
    async setSpam(enquiryId: string, isSpam: unknown): Promise<EnquiryResult> {
      const parsed = z.object({ enquiryId: z.string().uuid(), isSpam: z.boolean() }).safeParse({ enquiryId, isSpam });
      if (!parsed.success) return failure("VALIDATION");
      const { error } = await client.rpc("set_enquiry_spam", {
        p_enquiry_id: parsed.data.enquiryId,
        p_is_spam: parsed.data.isSpam,
      });
      if (error) {
        if (error.code === "PGRST202") {
          return {
            ok: false,
            code: "BACKEND_UNAVAILABLE",
            message: "Spam moderation requires applying the pending Stage 2A enquiry migration first.",
          };
        }
        return classify(error);
      }
      return {
        ok: true,
        code: "SUCCESS",
        message: parsed.data.isSpam ? "Enquiry marked as spam." : "Enquiry unmarked as spam.",
      };
    },
    async addNote(enquiryId: string, note: unknown): Promise<EnquiryResult> {
      const parsed = enquiryNoteSchema.safeParse({ enquiryId, note });
      if (!parsed.success) {
        return failure("VALIDATION", parsed.error.flatten().fieldErrors as Record<string, string[]>);
      }
      const { error } = await client.rpc("add_enquiry_note", {
        p_enquiry_id: parsed.data.enquiryId,
        p_note: parsed.data.note,
      });
      if (error) {
        if (error.code === "PGRST202") {
          return {
            ok: false,
            code: "BACKEND_UNAVAILABLE",
            message: "Follow-up notes require applying the pending Stage 2B.2 migration first.",
          };
        }
        return classify(error);
      }
      return {
        ok: true,
        code: "SUCCESS",
        message: "Follow-up note saved.",
      };
    },
  };
}
