"use server";

import { revalidatePath } from "next/cache";
import {
  AuthorizationError,
  requireAal2Admin,
  requireUser,
} from "@/features/auth/authorization";
import { executeCreateEnquiryAction } from "@/features/enquiries/action-core";
import {
  executeEnquiryRuntimeDiagnostic,
  type EnquiryRuntimeDiagnosticResult,
} from "@/features/enquiries/runtime-diagnostic";
import { createEnquiryService, type EnquiryResult } from "@/features/enquiries/service";
import { isOfflineLocalDev } from "@/lib/supabase/config";
import { createServerClient } from "@/lib/supabase/server";

export async function createEnquiryAction(
  _state: EnquiryResult,
  formData: FormData,
): Promise<EnquiryResult> {
  return executeCreateEnquiryAction(_state, formData);
}

export async function updateEnquiryStatusAction(_state: EnquiryResult, formData: FormData): Promise<EnquiryResult> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Enquiry updates require an isolated test environment and are disabled in offline mode.",
    };
  }
  try {
    const principal = await requireUser();
    const isAuthorized =
      principal.role === "owner_agent" ||
      principal.role === "admin";
    if (!isAuthorized) throw new AuthorizationError("ROLE_REQUIRED");
    const client = await createServerClient();
    const result = await createEnquiryService(client as never, { enabled: true }).updateStatus(String(formData.get("enquiryId") ?? ""), formData.get("status"));
    if (result.ok) {
      revalidatePath("/dashboard/enquiries");
      revalidatePath("/admin/enquiries");
    }
    return result;
  } catch {
    return { ok: false, code: "FORBIDDEN", message: "You cannot update this enquiry." };
  }
}

export async function setEnquirySpamAction(
  _state: EnquiryResult,
  formData: FormData,
): Promise<EnquiryResult> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Enquiry spam moderation requires an isolated test environment and is disabled in offline mode.",
    };
  }
  try {
    const client = await createServerClient();
    await requireAal2Admin({ client });
    const rawSpam = formData.get("isSpam");
    if (rawSpam !== "true" && rawSpam !== "false") {
      return { ok: false, code: "VALIDATION", message: "Select a valid spam action." };
    }
    const result = await createEnquiryService(client as never, { enabled: true }).setSpam(
      String(formData.get("enquiryId") ?? ""),
      rawSpam === "true",
    );
    if (result.ok) {
      revalidatePath("/dashboard/enquiries");
      revalidatePath("/admin/enquiries");
    }
    return result;
  } catch {
    return { ok: false, code: "FORBIDDEN", message: "AAL2 administrator access is required to moderate spam enquiries." };
  }
}

export async function addEnquiryNoteAction(
  _state: EnquiryResult,
  formData: FormData,
): Promise<EnquiryResult> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Enquiry notes require an isolated test environment and are disabled in offline mode.",
    };
  }
  try {
    const principal = await requireUser();
    const isAuthorized =
      principal.role === "owner_agent" ||
      principal.role === "admin";
    if (!isAuthorized) throw new AuthorizationError("ROLE_REQUIRED");

    const client = await createServerClient();
    const result = await createEnquiryService(client as never, { enabled: true }).addNote(
      String(formData.get("enquiryId") ?? ""),
      formData.get("note"),
    );
    if (result.ok) {
      revalidatePath("/dashboard/enquiries");
      revalidatePath("/admin/enquiries");
    }
    return result;
  } catch {
    return { ok: false, code: "FORBIDDEN", message: "You cannot add notes to this enquiry." };
  }
}

export async function runEnquiryRuntimeDiagnosticAction(
  _state: EnquiryRuntimeDiagnosticResult,
  _formData: FormData,
): Promise<EnquiryRuntimeDiagnosticResult> {
  void _state;
  void _formData;
  return executeEnquiryRuntimeDiagnostic();
}
