# SAT12 Staging Environment Setup & Isolation Guide

This document explains how to connect **Vercel Preview** deployments to a dedicated **staging Supabase project** while keeping **Vercel Production** and the production Supabase project completely isolated and untouched.

---

## 1. Required Vercel Preview Environment Variables

Configure these **only** in the **Preview** scope inside Vercel Project Settings → Environment Variables:

| Variable | Scope | Expected Value |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **Preview** | `https://<staging-project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Preview** | Publishable (`anon`) key of the staging Supabase project |
| `NEXT_PUBLIC_SITE_URL` | **Preview** | Exact HTTPS origin of the Preview / Staging URL (for example `https://<staging-preview-domain>` with no trailing slash, query, or path) |
| `SAT12_ENQUIRIES_ENABLED` | **Preview** | `"false"` (Note: [dependencies.ts](../../src/features/enquiries/providers/dependencies.ts) also disables the Upstash rate limiter whenever `VERCEL_ENV !== "production"`) |

> **Never place operational secrets on Vercel:** `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `SUPABASE_DB_PASSWORD`, and `SUPABASE_ACCESS_TOKEN` must stay on the local operator machine (`.env.supabase.local` / secret manager) and must **never** be configured in Vercel.

> **Fail-closed runtime protection:** [src/lib/supabase/config.ts](../../src/lib/supabase/config.ts), [src/lib/supabase/browser.ts](../../src/lib/supabase/browser.ts), and [next.config.ts](../../next.config.ts) enforce that when `VERCEL_ENV === "preview"` (or `NEXT_PUBLIC_VERCEL_ENV === "preview"`), missing `NEXT_PUBLIC_SUPABASE_URL` or any URL pointing to the production project (`mveicefdvdgeyxalgnue.supabase.co`) throws an error at build time and runtime instead of falling back to production.

---

## 2. Required Supabase Staging Configuration & Migrations

1. Create a dedicated non-production Supabase project (**PostgreSQL 17**, matching `supabase/config.toml`).
2. Prepare a local operator env file (ignored by git) with:
   - `SUPABASE_PROJECT_REF=<staging-project-ref>`
   - `SAT12_APPROVED_PROJECT_REF=<staging-project-ref>`
   - `NEXT_PUBLIC_SUPABASE_URL=https://<staging-project-ref>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<staging-publishable-key>`
   - `SAT12_DEVELOPMENT_DATA_CONFIRMED=true`
   - `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_URL`, `SUPABASE_SERVICE_ROLE_KEY`
3. Verify the target guard before running any migration command:
   ```bash
   npm run supabase:target
   ```
4. Preview and apply **only the 9 approved migrations** using the allowlisted runner ([scripts/run-supabase-migrations.mjs](../../scripts/run-supabase-migrations.mjs)):
   ```bash
   npm run supabase:migrations:preview
   SAT12_REMOTE_OPERATION_APPROVED=migrate:<staging-project-ref> npm run supabase:migrations:apply
   ```
   The runner copies `supabase/config.toml` and **only** the 9 allowlisted migration files (`20261013143000` through `20261027120000`) into an isolated temporary directory before invoking the Supabase CLI. Unfinished local WIP migrations such as `20261031120000_stage5g_projects_locations.sql` stay untouched in the repository and are never pushed automatically.

---

## 3. Authentication & Callback URL Configuration

In the **staging** Supabase Dashboard (refer to [stage3-auth-setup.md](../stage3-auth-setup.md)):

1. **Authentication → Providers → Email:**
   - Enable **Email/Password** and **Confirm email**.
   - Keep Google and other OAuth providers **disabled**.
2. **Authentication → Multi-Factor Authentication:**
   - Enable **TOTP** factors (required for AAL2 admin verification).
3. **Authentication → URL Configuration:**
   - Set **Site URL** to the exact `NEXT_PUBLIC_SITE_URL` configured for Preview.
   - Add `<NEXT_PUBLIC_SITE_URL>/auth/callback` (and any approved branch-preview callback URLs) to **Redirect URLs**.
4. **Initial Staging Accounts & Bootstrap:**
   - Sign up and confirm an initial admin user and any `owner_agent` test users.
   - Run the one-time bootstrap script against staging to promote the first admin:
     ```bash
     SAT12_REMOTE_OPERATION_APPROVED=bootstrap:<staging-project-ref> npm run supabase:bootstrap-admin
     ```
   - Sign in as that admin on Preview, enroll TOTP on `/auth/mfa`, and approve `owner_agent` test accounts via `/admin/users`.

> **Note on dynamic preview URLs:** [getTrustedSiteOrigin](../../src/lib/supabase/config.ts) uses the explicit `NEXT_PUBLIC_SITE_URL` rather than request `Host` or `VERCEL_URL`. Configure Preview to use a consistent branch alias matching `NEXT_PUBLIC_SITE_URL` so signup and password-reset callbacks return to the same Preview origin.

---

## 4. Storage Bucket Setup

The allowlisted migration `20261017180000_stage3_storage.sql` (and `20261020200000_allow_orphan_image_delete_select.sql`) automatically creates and secures the staging bucket:

- **Bucket:** `property-images` (`public: false`, `file_size_limit: 5242880` [5 MiB], `allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp']`)
- **Policies:**
  - `INSERT` (`authenticated`): owner-agent uploads to `<owner_id>/<property_id>/<revision_id>/<image_id>.<ext>` for `draft`/`rejected` revisions without active legal holds.
  - `SELECT` (`anon, authenticated`): published images on non-archived properties, owner reads, AAL2 admin reads, and owner orphan-cleanup reads.
  - `DELETE` (`authenticated`): owner-agent deletes for editable revisions after removing `public.property_images` metadata.
- **Next.js Image Optimization:** [next.config.ts](../../next.config.ts) calls `resolveSupabaseImageRemotePatterns()` so Preview automatically allows `https://<staging-project-ref>.supabase.co/storage/v1/object/sign/property-images/**` during `next build` without allowing arbitrary external image hosts.

---

## 5. How to Verify Preview Is Connected to Staging (Without Printing Secrets)

1. **Build & startup check:** Preview deployments build cleanly only when `VERCEL_ENV=preview` and `NEXT_PUBLIC_SUPABASE_URL` points to an HTTPS `*.supabase.co` host other than `mveicefdvdgeyxalgnue.supabase.co`.
2. **Browser Network inspection:** Open the Preview deployment with DevTools → **Network** open and load `/` or `/auth/login`. Verify all Auth/REST/Storage requests go to `https://<staging-project-ref>.supabase.co` and **never** `mveicefdvdgeyxalgnue.supabase.co`.
3. **Auth callback check:** Inspect the `redirect_to` query parameter on `/auth/signup` or `/auth/recover` network requests and verify it points to the Preview `NEXT_PUBLIC_SITE_URL`.
4. **Canary listing check:** Create a clearly labeled staging draft (for example `"Staging Canary Property"`) on Preview and verify it appears on Preview's agent/admin dashboards and does not exist in Production.
5. **Local operator target check:** Run `npm run supabase:target` locally to confirm CLI operations target `<staging-project-ref>`.

---

## 6. How to Verify Production Remains Unchanged

1. Confirm Vercel **Production**-scoped variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`) remain unchanged and point only to `https://mveicefdvdgeyxalgnue.supabase.co` and the production domain.
2. Confirm no **Preview**-scoped variables overwrite **Production** scope in Vercel.
3. Load the live Production `/` and `/properties/[propertyId]` pages in a browser (read-only) and verify production inventory and signed image URLs (`mveicefdvdgeyxalgnue.supabase.co`) are unaffected by staging actions or staging canary records.
