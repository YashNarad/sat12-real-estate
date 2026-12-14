"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  AuthorizationError,
  requireAal2Admin,
  requireAdmin,
} from "@/features/auth/authorization";
import { isOfflineLocalDev } from "@/lib/supabase/config";
import { createServerClient } from "@/lib/supabase/server";

const ownerAgentApprovalSchema = z.object({
  targetProfileId: z.string().uuid("Select a valid account."),
  reason: z
    .string()
    .trim()
    .min(3, "Explain why owner/agent access is being approved.")
    .max(1000, "Keep the audit reason under 1,000 characters."),
});

export type AdminRoleActionState = {
  ok: boolean;
  message: string;
  code?:
    | "AUTH_REQUIRED"
    | "MFA_REQUIRED"
    | "FORBIDDEN"
    | "VALIDATION"
    | "TARGET_UNAVAILABLE"
    | "STALE_TARGET"
    | "RETRYABLE";
  fieldErrors?: Partial<Record<"targetProfileId" | "reason", string[]>>;
};

export type ListingModerationActionState = {
  ok: boolean;
  message: string;
  code?: "AUTH_REQUIRED" | "MFA_REQUIRED" | "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "RETRYABLE";
  fieldErrors?: Partial<Record<"revisionId" | "propertyId" | "notes" | "badge" | "reason", string[]>>;
};

const listingModerationSchema = z.object({
  intent: z.enum(["approve", "reject", "publish", "archive", "restore", "badge"]),
  revisionId: z.string().uuid("Select a valid listing revision."),
  propertyId: z.string().uuid("Select a valid property."),
  notes: z.string().trim().max(2000, "Keep review notes under 2,000 characters.").default(""),
  badge: z.enum(["featured", "new"]).optional(),
  reason: z.string().trim().max(1000, "Keep the audit reason under 1,000 characters.").default(""),
}).superRefine((value, context) => {
  if (value.intent === "reject" && value.notes.length < 3) context.addIssue({ code: "custom", path: ["notes"], message: "Explain why the listing is being rejected." });
  if (value.intent === "badge" && !value.badge) context.addIssue({ code: "custom", path: ["badge"], message: "Select an approved badge." });
  if (value.intent === "badge" && value.reason.length < 3) context.addIssue({ code: "custom", path: ["reason"], message: "Explain why the badge is changing." });
});

function authorizationFailure(error: AuthorizationError): AdminRoleActionState {
  if (error.code === "AUTH_REQUIRED") {
    return { ok: false, code: "AUTH_REQUIRED", message: "Sign in to continue." };
  }
  if (error.code === "MFA_REQUIRED") {
    return {
      ok: false,
      code: "MFA_REQUIRED",
      message: "Verify your administrator MFA session before changing roles.",
    };
  }
  return {
    ok: false,
    code: "FORBIDDEN",
    message: "Administrator access is required.",
  };
}

export async function approveOwnerAgent(
  _state: AdminRoleActionState,
  formData: FormData,
): Promise<AdminRoleActionState> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Administrator role changes require an isolated test environment and are disabled in offline mode.",
    };
  }
  try {
    const client = await createServerClient();
    const principal = await requireAdmin({ client });
    const parsed = ownerAgentApprovalSchema.safeParse({
      targetProfileId: formData.get("targetProfileId"),
      reason: formData.get("reason"),
    });

    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION",
        message: "Check the target account and audit reason.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    if (parsed.data.targetProfileId === principal.id) {
      return {
        ok: false,
        code: "FORBIDDEN",
        message: "Administrators cannot change their own role.",
      };
    }

    const target = await client
      .from("profiles")
      .select("id, role")
      .eq("id", parsed.data.targetProfileId)
      .single();

    if (target.error || !target.data) {
      return {
        ok: false,
        code: "TARGET_UNAVAILABLE",
        message: "The selected account is unavailable.",
      };
    }
    if (target.data.role !== "user") {
      return {
        ok: false,
        code: "STALE_TARGET",
        message: "This account is no longer awaiting owner/agent approval.",
      };
    }

    const result = await client.rpc("set_user_role", {
      p_target_id: parsed.data.targetProfileId,
      p_role: "owner_agent",
      p_reason: parsed.data.reason,
    });
    if (result.error) {
      return result.error.code === "42501"
        ? {
            ok: false,
            code: "FORBIDDEN",
            message: "The role change was not authorized.",
          }
        : {
            ok: false,
            code: "RETRYABLE",
            message: "The role change could not be completed.",
          };
    }

    revalidatePath("/admin/users");
    return { ok: true, message: "Owner/agent access approved." };
  } catch (error) {
    if (error instanceof AuthorizationError) return authorizationFailure(error);
    return {
      ok: false,
      code: "RETRYABLE",
      message: "The role change could not be completed.",
    };
  }
}

function listingAuthorizationFailure(error: AuthorizationError): ListingModerationActionState {
  if (error.code === "AUTH_REQUIRED") return { ok: false, code: "AUTH_REQUIRED", message: "Sign in to continue." };
  if (error.code === "MFA_REQUIRED") return { ok: false, code: "MFA_REQUIRED", message: "Verify your administrator MFA session before moderating listings." };
  return { ok: false, code: "FORBIDDEN", message: "Administrator access is required." };
}

export async function moderateListing(
  _state: ListingModerationActionState,
  formData: FormData,
): Promise<ListingModerationActionState> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Administrator moderation actions require an isolated test environment and are disabled in offline mode.",
    };
  }
  try {
    const client = await createServerClient();
    const parsed = listingModerationSchema.safeParse({
      intent: formData.get("intent"), revisionId: formData.get("revisionId"), propertyId: formData.get("propertyId"),
      notes: formData.get("notes") ?? "", badge: formData.get("badge") || undefined, reason: formData.get("reason") ?? "",
    });
    if (!parsed.success) {
      await requireAdmin({ client });
      return { ok: false, code: "VALIDATION", message: "Check the moderation details.", fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const value = parsed.data;
    if (value.intent === "archive" || value.intent === "restore") {
      await requireAal2Admin({ client });
    } else {
      await requireAdmin({ client });
    }
    const operation = value.intent === "approve"
      ? { name: "approve_listing" as const, args: { p_revision_id: value.revisionId, p_notes: value.notes || null }, message: "Listing approved." }
      : value.intent === "reject"
        ? { name: "reject_listing" as const, args: { p_revision_id: value.revisionId, p_notes: value.notes }, message: "Listing rejected with an audit note." }
        : value.intent === "publish"
          ? { name: "publish_listing" as const, args: { p_revision_id: value.revisionId }, message: "Listing published." }
          : value.intent === "archive"
            ? { name: "archive_listing" as const, args: { p_property_id: value.propertyId }, message: "Property archived." }
            : value.intent === "restore"
              ? { name: "restore_listing" as const, args: { p_property_id: value.propertyId }, message: "Property restored." }
              : { name: "set_listing_badge" as const, args: { p_revision_id: value.revisionId, p_badge: value.badge!, p_reason: value.reason }, message: "Listing badge updated." };
    const result = await client.rpc(operation.name as never, operation.args as never);
    if (result.error) {
      if (result.error.code === "42501") return { ok: false, code: "FORBIDDEN", message: "This moderation action was not authorized." };
      if (result.error.code === "P0001" || result.error.code === "P0002") return { ok: false, code: "CONFLICT", message: "The listing state changed. Refresh before deciding again." };
      if (result.error.code === "23514") return { ok: false, code: "VALIDATION", message: "The moderation details do not meet the required rules." };
      if (value.intent === "restore" && result.error.code === "PGRST202") {
        return { ok: false, code: "RETRYABLE", message: "Restoring archived properties requires applying the pending restore migration first." };
      }
      return { ok: false, code: "RETRYABLE", message: "The moderation action could not be completed." };
    }
    revalidatePath("/admin/listings");
    revalidatePath(`/admin/listings/${value.revisionId}`);
    if (value.intent === "publish" || value.intent === "archive" || value.intent === "restore" || value.intent === "badge") {
      revalidatePath("/");
      revalidatePath(`/properties/${value.propertyId}`);
      revalidatePath("/dashboard/properties");
    }
    return { ok: true, message: operation.message };
  } catch (error) {
    if (error instanceof AuthorizationError) return listingAuthorizationFailure(error);
    return { ok: false, code: "RETRYABLE", message: "The moderation action could not be completed." };
  }
}

export type PermanentDeleteActionState = {
  ok: boolean;
  message: string;
  outcome?: "hard_deleted" | "tombstoned";
  code?: "AUTH_REQUIRED" | "MFA_REQUIRED" | "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "RETRYABLE";
  fieldErrors?: Partial<Record<"propertyId" | "reason" | "confirmed", string[]>>;
};

const permanentDeleteSchema = z.object({
  propertyId: z.string().uuid("Select a valid property."),
  reason: z
    .string()
    .trim()
    .min(3, "Provide a deletion reason (at least 3 characters).")
    .max(1000, "Keep the deletion reason under 1,000 characters."),
  confirmed: z.literal("true", {
    error: "Confirm permanent removal before proceeding.",
  }),
});

export async function permanentlyDeletePropertyAction(
  _state: PermanentDeleteActionState,
  formData: FormData,
): Promise<PermanentDeleteActionState> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Permanent property removal requires an isolated test environment and is disabled in offline mode.",
    };
  }

  try {
    const client = await createServerClient();
    await requireAal2Admin({ client });

    const parsed = permanentDeleteSchema.safeParse({
      propertyId: formData.get("propertyId"),
      reason: formData.get("reason") ?? "",
      confirmed: formData.get("confirmed"),
    });

    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION",
        message: "Check the permanent removal details.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    const { propertyId, reason } = parsed.data;
    const result = await client.rpc(
      "permanently_delete_property" as never,
      { p_property_id: propertyId, p_reason: reason } as never,
    );

    if (result.error) {
      const msg = result.error.message ?? "";
      if (msg.includes("SAT12_LEGAL_HOLD_ACTIVE")) {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "This property has an active legal hold and cannot be permanently removed.",
        };
      }
      if (msg.includes("SAT12_AAL2_ADMIN_REQUIRED") || result.error.code === "42501") {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "AAL2 administrator access is required to permanently remove properties.",
        };
      }
      if (msg.includes("SAT12_PROPERTY_PERMANENTLY_DELETED")) {
        return {
          ok: false,
          code: "CONFLICT",
          message: "This property has already been permanently removed.",
        };
      }
      if (result.error.code === "P0001" || result.error.code === "P0002") {
        return {
          ok: false,
          code: "CONFLICT",
          message: "The property state changed or could not be found. Refresh before trying again.",
        };
      }
      if (result.error.code === "22023" || result.error.code === "23514") {
        return {
          ok: false,
          code: "VALIDATION",
          message: "Provide a valid deletion reason.",
        };
      }
      if (result.error.code === "PGRST202") {
        return {
          ok: false,
          code: "RETRYABLE",
          message: "Permanent property removal requires applying the pending removal migration first.",
        };
      }
      return {
        ok: false,
        code: "RETRYABLE",
        message: "Permanent property removal could not be completed.",
      };
    }

    revalidatePath("/");
    revalidatePath(`/properties/${propertyId}`);
    revalidatePath("/dashboard/properties");
    revalidatePath("/admin/listings");

    const outcome =
      (result.data as { outcome?: string } | null)?.outcome === "tombstoned"
        ? "tombstoned"
        : "hard_deleted";

    return {
      ok: true,
      outcome,
      message:
        outcome === "tombstoned"
          ? "Property permanently removed from public inventory. Retained enquiry and audit records remain restricted."
          : "Property permanently deleted from inventory. Associated images are queued for 30-day retention cleanup.",
    };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return listingAuthorizationFailure(error);
    }
    return {
      ok: false,
      code: "RETRYABLE",
      message: "Permanent property removal could not be completed.",
    };
  }
}
