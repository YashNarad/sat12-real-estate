import "server-only";

import { createServerClient as createSupabaseServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { getPublicSupabaseEnvironment, isOfflineLocalDev } from "./config";
import type { Database } from "@/types/database.generated";

export async function createServerClient() {
  if (isOfflineLocalDev()) {
    throw new Error(
      "Supabase server client creation is disabled in offline local development mode (SAT12_OFFLINE_LOCAL_DEV=true).",
    );
  }
  const cookieStore = await cookies();
  const { url, publishableKey } = getPublicSupabaseEnvironment();
  return createSupabaseServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot write cookies. Proxy refresh owns that path.
        }
      },
    },
  });
}
