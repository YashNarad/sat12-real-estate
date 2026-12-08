"use client";

import { createBrowserClient as createSupabaseBrowserClient } from "@supabase/ssr";

import { getPublicSupabaseEnvironment, isOfflineLocalDev } from "./config";
import type { Database } from "@/types/database.generated";

export function createBrowserClient() {
  const environment = {
    NODE_ENV: process.env.NODE_ENV,
    SAT12_OFFLINE_LOCAL_DEV:
      process.env.SAT12_OFFLINE_LOCAL_DEV ||
      (process.env.NODE_ENV === "development" ? process.env.NEXT_PUBLIC_OFFLINE_LOCAL_DEV : undefined),
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
  };
  if (isOfflineLocalDev(environment)) {
    throw new Error(
      "Supabase browser client creation is disabled in offline local development mode (SAT12_OFFLINE_LOCAL_DEV=true).",
    );
  }
  const { url, publishableKey } = getPublicSupabaseEnvironment(environment);
  return createSupabaseBrowserClient<Database>(url, publishableKey);
}
