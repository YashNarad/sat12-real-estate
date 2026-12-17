import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getPublicSupabaseEnvironment, isOfflineLocalDev } from "./config";
import type { Database } from "@/types/database.generated";

export function getServiceRoleKey(
  environment: Record<string, string | undefined> = process.env,
): string {
  const key = environment.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required.");
  }
  return key;
}

/**
 * Creates a server-only Supabase client authenticated with SUPABASE_SERVICE_ROLE_KEY.
 *
 * This client is strictly scoped for server-mediated operations such as public enquiry
 * submissions where application-layer abuse controls (gate switch, trusted Vercel client IP,
 * HMAC tokenization, and Upstash distributed rate limits) are verified on Next.js before
 * executing the database RPC.
 *
 * It must NEVER be exposed to browser code or client-side bundles.
 */
export function createEnquiryServiceClient(
  environment: Record<string, string | undefined> = process.env,
) {
  const { url } = getPublicSupabaseEnvironment(environment);
  const serviceRoleKey = getServiceRoleKey(environment);

  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function createServiceRoleClient(
  environment: Record<string, string | undefined> = process.env,
) {
  if (isOfflineLocalDev(environment)) {
    throw new Error("SAT12_SERVICE_ROLE_OFFLINE_DISABLED");
  }
  return createEnquiryServiceClient(environment);
}
