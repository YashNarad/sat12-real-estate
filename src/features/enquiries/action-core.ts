import "server-only";

import { headers } from "next/headers";
import { resolveBuyerSession } from "@/features/auth/authorization";
import type { EnquiryAbuseDependencies } from "@/features/enquiries/abuse-protection";
import {
  createEnquiryAbuseDependencies,
  unconfiguredDependencies,
} from "@/features/enquiries/providers/dependencies";
import { createEnquiryService, type EnquiryResult } from "@/features/enquiries/service";
import { submitPublicEnquiry } from "@/features/enquiries/submission";
import { createEnquiryServiceClient } from "@/lib/supabase/service-role";
import { isOfflineLocalDev } from "@/lib/supabase/config";

export interface CreateEnquiryActionOverrides {
  dependencies?: EnquiryAbuseDependencies;
  client?: { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }> };
}

export async function executeCreateEnquiryAction(
  _state: EnquiryResult,
  formData: FormData,
  overrides?: CreateEnquiryActionOverrides,
): Promise<EnquiryResult> {
  if (isOfflineLocalDev()) {
    return {
      ok: false,
      code: "BACKEND_UNAVAILABLE",
      message: "Enquiry submissions are disabled in offline local development mode.",
    };
  }
  const enabled = process.env.SAT12_ENQUIRIES_ENABLED === "true";
  const requestHeaders = enabled ? await headers() : new Headers();
  const dependencies = enabled
    ? createEnquiryAbuseDependencies(
        process.env,
        overrides?.dependencies ? { injected: overrides.dependencies } : undefined,
      )
    : unconfiguredDependencies;

  return submitPublicEnquiry({
    enabled,
    headers: requestHeaders,
    formData,
    dependencies,
    submit: async (input) => {
      // Mandatory authenticated session required for property enquiries.
      // Anonymous visitors are stopped immediately.
      const sessionResult = await resolveBuyerSession();
      if (sessionResult.status === "anonymous") {
        return {
          ok: false,
          code: "AUTH_REQUIRED",
          message: "Please sign in to send a property enquiry.",
        };
      }
      if (sessionResult.status === "failed") {
        return {
          ok: false,
          code: "SUBMISSION_FAILED",
          message: "We could not verify your session. Please sign in again or try again later.",
        };
      }

      // Verified user ID from authenticated session, never from untrusted browser input
      const senderId = sessionResult.id;
      const client = overrides?.client ?? createEnquiryServiceClient();
      return createEnquiryService(client as never, { enabled: true }).submit(input, senderId);
    },
  });
}
