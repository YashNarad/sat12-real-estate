-- Tiered admin authorization:
-- - private.is_admin() grants ordinary admin read access without requiring AAL2.
-- - private.is_aal2_admin() remains strict (role = 'admin' AND auth.jwt() ->> 'aal' = 'aal2')
--   for high-impact actions (permanent deletion, archive/restore, retention cleanup, spam moderation).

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

revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

drop policy if exists "users read own profile" on public.profiles;
create policy "users read own profile"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or private.is_admin());

drop policy if exists "users read permitted image metadata" on public.property_images;
create policy "users read permitted image metadata"
on public.property_images for select to anon, authenticated
using (
  exists (
    select 1
    from public.property_revisions r
    join public.properties p on p.id = r.property_id
    where r.id = property_images.revision_id
      and p.archived_at is null
      and p.published_revision_id = r.id
      and r.status = 'published'
  )
  or exists (
    select 1
    from public.property_revisions r
    join public.properties p on p.id = r.property_id
    where r.id = property_images.revision_id
      and p.owner_id = (select auth.uid())
  )
  or private.is_admin()
);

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

drop policy if exists "owners and admins read approvals" on public.listing_approvals;
create policy "owners and admins read approvals"
on public.listing_approvals for select to authenticated
using (private.owns_property(property_id) or private.is_admin());

drop policy if exists "aal2 admins read role audit" on public.role_audit_log;
create policy "aal2 admins read role audit"
on public.role_audit_log for select to authenticated
using (private.is_admin());

drop policy if exists "aal2 admins read legal holds" on public.legal_holds;
create policy "aal2 admins read legal holds"
on public.legal_holds for select to authenticated
using (private.is_admin());

drop policy if exists "aal2 admins read retention audit" on public.retention_audit_log;
create policy "aal2 admins read retention audit"
on public.retention_audit_log for select to authenticated
using (private.is_admin());

drop policy if exists "owners and admins read badge audit" on public.listing_badge_audit_log;
create policy "owners and admins read badge audit"
on public.listing_badge_audit_log for select to authenticated
using (private.owns_property(property_id) or private.is_admin());

commit;
