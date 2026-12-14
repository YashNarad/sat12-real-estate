import { z } from "zod";

export const ENQUIRY_CONSENT_POLICY_VERSION = "provisional-v1";

const trimmed = (minimum: number, maximum: number, label: string) => z.string().trim()
  .min(minimum, `${label} must be at least ${minimum} characters.`)
  .max(maximum, `${label} must be at most ${maximum} characters.`);

export const enquiryInputSchema = z.object({
  propertyId: z.string().uuid("Choose a valid property."),
  name: trimmed(2, 100, "Full name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(320),
  phone: z.string().trim().max(20, "Phone number must be at most 20 characters.")
    .refine((value) => value === "" || /^[+()\-\s0-9]{7,20}$/u.test(value), "Enter a valid phone number."),
  message: trimmed(10, 2000, "Message"),
  website: z.string().max(0, "Submission could not be accepted."),
  consentAccepted: z.boolean().refine(
    (value) => value === true,
    "Accept the provisional contact consent to send your enquiry.",
  ),
  consentPolicyVersion: z.string().trim().min(3).max(64).default(ENQUIRY_CONSENT_POLICY_VERSION),
}).strict();

export const enquiryStatusSchema = z.enum(["new", "contacted", "closed"]);
export const adminEnquiryStatusSchema = z.enum(["new", "contacted", "closed", "spam"]);
export const enquiryNoteSchema = z.object({
  enquiryId: z.string().uuid("Select a valid enquiry."),
  note: trimmed(2, 2000, "Follow-up note"),
}).strict();
export type EnquiryInput = z.infer<typeof enquiryInputSchema>;
export type EnquiryStatus = z.infer<typeof enquiryStatusSchema>;
export type AdminEnquiryStatus = z.infer<typeof adminEnquiryStatusSchema>;
export type EnquiryNoteInput = z.infer<typeof enquiryNoteSchema>;

export function enquiryFromFormData(formData: FormData) {
  return enquiryInputSchema.safeParse({
    propertyId: formData.get("propertyId"), name: formData.get("name"),
    email: formData.get("email"), phone: formData.get("phone") ?? "",
    message: formData.get("message"), website: formData.get("website") ?? "",
    consentAccepted: formData.get("consent") === "on",
    consentPolicyVersion: ENQUIRY_CONSENT_POLICY_VERSION,
  });
}
