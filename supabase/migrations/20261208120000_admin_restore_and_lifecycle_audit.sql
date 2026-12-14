create table public.listing_lifecycle_audit_log (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete restrict,
  published_revision_id uuid,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  action text not null check (action in ('archived', 'restored')),
  created_at timestamptz not null default now(),
  foreign key (published_revision_id, property_id)
    references public.property_revisions (id, property_id) on delete restrict
);

create index listing_lifecycle_audit_property_idx
  on public.listing_lifecycle_audit_log (property_id, created_at desc);

alter table public.listing_lifecycle_audit_log enable row level security;

revoke all on table public.listing_lifecycle_audit_log from public, anon, authenticated;

create policy "aal2 admins read listing lifecycle audit"
on public.listing_lifecycle_audit_log for select to authenticated
using (private.is_aal2_admin());

grant select on public.listing_lifecycle_audit_log to authenticated;

create or replace function public.archive_listing(p_property_id uuid)
returns public.properties
language plpgsql
security definer
set search_path = ''
as $$
declare v_property public.properties;
begin
  if not private.is_aal2_admin() then
    raise exception using errcode = '42501', message = 'SAT12_AAL2_ADMIN_REQUIRED';
  end if;

  select * into v_property
  from public.properties
  where id = p_property_id
  for update;

  if not found or v_property.archived_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_PROPERTY_STATE';
  end if;

  update public.properties
  set archived_at = now()
  where id = p_property_id
  returning * into v_property;

  insert into public.listing_lifecycle_audit_log (
    property_id, published_revision_id, actor_id, action
  ) values (
    v_property.id, v_property.published_revision_id, (select auth.uid()), 'archived'
  );

  return v_property;
end;
$$;

create function public.restore_listing(p_property_id uuid)
returns public.properties
language plpgsql
security definer
set search_path = ''
as $$
declare v_property public.properties;
begin
  if not private.is_aal2_admin() then
    raise exception using errcode = '42501', message = 'SAT12_AAL2_ADMIN_REQUIRED';
  end if;

  select * into v_property
  from public.properties
  where id = p_property_id
  for update;

  if not found or v_property.archived_at is null then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_PROPERTY_STATE';
  end if;

  update public.properties
  set archived_at = null
  where id = p_property_id
  returning * into v_property;

  insert into public.listing_lifecycle_audit_log (
    property_id, published_revision_id, actor_id, action
  ) values (
    v_property.id, v_property.published_revision_id, (select auth.uid()), 'restored'
  );

  return v_property;
end;
$$;

revoke all on function public.archive_listing(uuid) from public, anon;
revoke all on function public.restore_listing(uuid) from public, anon;
grant execute on function public.archive_listing(uuid) to authenticated;
grant execute on function public.restore_listing(uuid) to authenticated;
