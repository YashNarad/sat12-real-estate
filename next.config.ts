import type { NextConfig } from "next";

import {
  isOfflineLocalDev,
  resolveSupabaseImageRemotePatterns,
} from "./src/lib/supabase/config";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    NEXT_PUBLIC_VERCEL_ENV:
      process.env.VERCEL_ENV ?? process.env.NEXT_PUBLIC_VERCEL_ENV ?? "",
    NEXT_PUBLIC_OFFLINE_LOCAL_DEV: isOfflineLocalDev() ? "true" : "",
  },
  experimental: {
    turbopackPluginRuntimeStrategy: "workerThreads",
    serverActions: {
      // Property images are validated again at 5 MiB in the action. The small
      // overhead allowance keeps valid multipart uploads below this hard cap.
      bodySizeLimit: "6mb",
    },
  },
  images: {
    remotePatterns: resolveSupabaseImageRemotePatterns(),
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
