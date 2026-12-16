-- Forward-only reconciliation of tiered admin authorization on mveicefdvdgeyxalgnue:
-- - Creates private.is_admin() for ordinary admin read access (no AAL2 required).
-- - Restores private.is_aal2_admin() to require role = 'admin' AND auth.jwt() ->> 'aal' = 'aal2'.
-- - Updates only the ordinary admin SELECT policies actually queried by AAL1 admin pages,
--   preserving exact policy names, roles, and least-privilege boundaries.
-- - Keeps legal_holds, role_audit_log, retention_audit_log, and all sensitive write RPCs
--   on strict private.is_aal2_admin().

begin;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_role() = 'admin', false);
$$;

create or replace function private.is_aal2_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    private.current_role() = 'admin'
    and auth.jwt() ->> 'aal' = 'aal2',
    false
  );
$$;

revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

revoke all on function private.is_aal2_admin() from public, anon;
grant execute on function private.is_aal2_admin() to authenticated;

drop policy if exists "users read own profile" on public.profiles;
create policy "users read own profile"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or private.is_admin());

drop policy if exists "aal2 admins read image metadata" on public.property_images;
create policy "aal2 admins read image metadata"
on public.property_images for select to authenticated
using (private.is_admin());

drop policy if exists "recipients and aal2 admins read enquiries" on public.enquiries;
create policy "recipients and aal2 admins read enquiries"
on public.enquiries for select to authenticated
using (
  sender_id = (select auth.uid())
  or (
    recipient_id = (select auth.uid())
    and private.is_owner_agent()
  )
  or private.is_admin()
);

drop policy if exists "owners read listing approvals" on public.listing_approvals;
create policy "owners read listing approvals"
on public.listing_approvals for select to authenticated
using (private.owns_property(property_id) or private.is_admin());

drop policy if exists "aal2 admins read listing badge audit" on public.listing_badge_audit_log;
create policy "aal2 admins read listing badge audit"
on public.listing_badge_audit_log for select to authenticated
using (private.is_admin());

commit;
