"use server";

import { revalidatePath } from "next/cache";
import {
  AuthorizationError,
  requireUser,
} from "@/features/auth/authorization";
import { executeCreateEnquiryAction } from "@/features/enquiries/action-core";
import { createEnquiryService, type EnquiryResult } from "@/features/enquiries/service";
import { createServerClient } from "@/lib/supabase/server";

export async function createEnquiryAction(
  _state: EnquiryResult,
  formData: FormData,
): Promise<EnquiryResult> {
  return executeCreateEnquiryAction(_state, formData);
}

export async function updateEnquiryStatusAction(_state: EnquiryResult, formData: FormData): Promise<EnquiryResult> {
  try {
    const principal = await requireUser();
    const isAuthorized =
      principal.role === "owner_agent" ||
      principal.role === "admin";
    if (!isAuthorized) throw new AuthorizationError("ROLE_REQUIRED");
    const client = await createServerClient();
    const result = await createEnquiryService(client as never, { enabled: true }).updateStatus(String(formData.get("enquiryId") ?? ""), formData.get("status"));
    if (result.ok) revalidatePath("/dashboard/enquiries");
    return result;
  } catch {
    return { ok: false, code: "FORBIDDEN", message: "You cannot update this enquiry." };
  }
}
