"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthorizationError, requireUser } from "@/features/auth/authorization";
import { normalizeIndianMobile } from "@/features/properties/contact";
import { isOfflineLocalDev } from "@/lib/supabase/config";
import { createServerClient } from "@/lib/supabase/server";
import type { ActionState } from "@/types/managed-property";

const profileContactSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Contact name must be at least 2 characters.")
    .max(100, "Contact name must be at most 100 characters."),
  phone: z
    .string()
    .trim()
    .transform((value) => normalizeIndianMobile(value) ?? "")
    .refine(
      (value) => value.length > 0,
      "Enter a valid 10-digit Indian mobile number starting with 6–9.",
    ),
});

export async function updateProfileContactAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Updating account contact details is disabled in offline local mode.",
    };
  }

  try {
    const client = await createServerClient();
    const principal = await requireUser({ client });

    const parsed = profileContactSchema.safeParse({
      fullName: formData.get("fullName") ?? "",
      phone: formData.get("phone") ?? "",
    });

    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION",
        message: "Check the highlighted contact fields.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    const { error } = await client
      .from("profiles")
      .update({
        full_name: parsed.data.fullName,
        phone: parsed.data.phone,
      })
      .eq("id", principal.id);

    if (error) {
      return {
        ok: false,
        code: "RETRYABLE",
        message: "Could not save your contact details. Please try again.",
      };
    }

    revalidatePath("/account");
    revalidatePath("/dashboard/properties");
    revalidatePath("/dashboard/properties/new");

    return {
      ok: true,
      message: "Saved contact details to your profile.",
      data: {
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
      },
    };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return {
        ok: false,
        code: "AUTH_REQUIRED",
        message: "Sign in to update your contact details.",
      };
    }
    return {
      ok: false,
      code: "RETRYABLE",
      message: "Could not save your contact details. Please try again.",
    };
  }
}
