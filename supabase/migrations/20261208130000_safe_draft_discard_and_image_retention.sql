alter table public.property_revisions
  add column discarded_at timestamptz;

drop index public.property_revisions_one_working_idx;

create unique index property_revisions_one_working_idx
  on public.property_revisions (property_id)
  where status in ('draft', 'submitted', 'approved', 'rejected')
    and discarded_at is null;

create or replace function private.revision_is_editable(p_revision_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.property_revisions r
    join public.properties p on p.id = r.property_id
    where r.id = p_revision_id
      and p.owner_id = (select auth.uid())
      and r.status in ('draft', 'rejected')
      and r.discarded_at is null
  );
$$;

create or replace function private.can_insert_property_image_object(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_path record;
begin
  select * into v_path from private.parse_property_image_path(p_name);
  if not found or v_path.owner_id <> (select auth.uid()) or not private.is_owner_agent() then
    return false;
  end if;
  return exists (
    select 1
    from public.properties p
    join public.property_revisions r on r.property_id = p.id
    where p.id = v_path.property_id
      and p.owner_id = v_path.owner_id
      and r.id = v_path.revision_id
      and r.status in ('draft', 'rejected')
      and r.discarded_at is null
      and not exists (
        select 1 from public.legal_holds h
        where h.released_at is null
          and (
            (h.entity_kind = 'property' and h.entity_id = p.id)
            or (h.entity_kind = 'revision' and h.entity_id = r.id)
            or (h.entity_kind = 'image' and h.entity_id = v_path.image_id)
          )
      )
  );
end;
$$;

create or replace function private.can_delete_property_image_metadata(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_path record;
begin
  select * into v_path from private.parse_property_image_path(p_name);
  if not found or v_path.owner_id <> (select auth.uid()) or not private.is_owner_agent() then
    return false;
  end if;
  return exists (
    select 1
    from public.properties p
    join public.property_revisions r on r.property_id = p.id
    where p.id = v_path.property_id
      and p.owner_id = v_path.owner_id
      and r.id = v_path.revision_id
      and r.status in ('draft', 'rejected')
      and r.discarded_at is null
      and not exists (
        select 1 from public.legal_holds h
        where h.released_at is null
          and h.entity_kind in ('property', 'revision', 'image')
          and h.entity_id = case h.entity_kind
            when 'property' then p.id
            when 'revision' then r.id
            when 'image' then v_path.image_id
          end
      )
  );
end;
$$;

create or replace function public.submit_listing(p_revision_id uuid)
returns public.property_revisions
language plpgsql
security definer
set search_path = ''
as $$
declare v_revision public.property_revisions;
begin
  select r.* into v_revision
  from public.property_revisions r
  join public.properties p on p.id = r.property_id
  where r.id = p_revision_id and p.owner_id = (select auth.uid())
  for update of r;
  if not found or not private.is_owner_agent() then
    raise exception using errcode = '42501', message = 'SAT12_REVISION_FORBIDDEN';
  end if;
  if v_revision.discarded_at is not null or v_revision.status not in ('draft', 'rejected') then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_REVISION_STATE';
  end if;
  if char_length(trim(v_revision.description)) < 10
    or not exists (select 1 from public.property_images where revision_id = p_revision_id)
  then
    raise exception using errcode = '23514', message = 'SAT12_LISTING_INCOMPLETE';
  end if;
  update public.property_revisions set status = 'submitted', submitted_at = now(),
    approved_at = null, rejection_reason = null
  where id = p_revision_id returning * into v_revision;
  return v_revision;
end;
$$;

create table public.storage_cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null check (bucket_id = 'property-images'),
  storage_path text not null unique,
  property_id uuid not null,
  revision_id uuid not null,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  reason text not null check (reason in ('draft_discarded', 'revision_deleted', 'orphan_recorded')),
  eligible_at timestamptz not null default (now() + interval '30 days'),
  cleaned_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

create index storage_cleanup_queue_eligible_idx
  on public.storage_cleanup_queue (eligible_at)
  where cleaned_at is null;

alter table public.storage_cleanup_queue enable row level security;

revoke all on table public.storage_cleanup_queue from public, anon, authenticated;

create policy "aal2 admins read storage cleanup queue"
on public.storage_cleanup_queue for select to authenticated
using (private.is_aal2_admin());

grant select on public.storage_cleanup_queue to authenticated;

create function private.can_retention_delete_property_image_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_aal2_admin()
    and exists (
      select 1 from public.storage_cleanup_queue q
      where q.bucket_id = 'property-images'
        and q.storage_path = p_name
        and q.cleaned_at is null
        and q.eligible_at <= now()
        and not exists (
          select 1 from public.legal_holds h
          where h.released_at is null
            and (
              (h.entity_kind = 'property' and h.entity_id = q.property_id)
              or (h.entity_kind = 'revision' and h.entity_id = q.revision_id)
            )
        )
    )
    and not exists (
      select 1 from public.property_images i
      where i.storage_path = p_name
    );
$$;

revoke all on function private.can_retention_delete_property_image_object(text) from public, anon;
grant execute on function private.can_retention_delete_property_image_object(text) to authenticated;

create policy "aal2 admins read retention queued property images"
on storage.objects for select to authenticated
using (
  bucket_id = 'property-images'
  and private.can_retention_delete_property_image_object(name)
);

create policy "aal2 admins delete retention queued property images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'property-images'
  and private.can_retention_delete_property_image_object(name)
);

create function public.discard_draft_revision(p_revision_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.property_revisions;
  v_property public.properties;
  v_has_history boolean;
  v_queued_count integer := 0;
  v_property_deleted boolean := false;
begin
  if not private.is_owner_agent() then
    raise exception using errcode = '42501', message = 'SAT12_OWNER_REQUIRED';
  end if;

  select * into v_revision
  from public.property_revisions
  where id = p_revision_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'SAT12_REVISION_NOT_FOUND';
  end if;

  select * into strict v_property
  from public.properties
  where id = v_revision.property_id
  for update;

  if v_property.owner_id <> (select auth.uid()) then
    raise exception using errcode = '42501', message = 'SAT12_PROPERTY_FORBIDDEN';
  end if;

  if v_revision.discarded_at is not null
    or v_revision.status not in ('draft', 'rejected')
    or v_property.published_revision_id = v_revision.id
  then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_REVISION_STATE';
  end if;

  if exists (
    select 1 from public.legal_holds h
    where h.released_at is null
      and (
        (h.entity_kind = 'property' and h.entity_id = v_property.id)
        or (h.entity_kind = 'revision' and h.entity_id = v_revision.id)
        or (
          h.entity_kind = 'image'
          and exists (
            select 1 from public.property_images i
            where i.revision_id = v_revision.id and i.id = h.entity_id
          )
        )
      )
  ) then
    raise exception using errcode = '42501', message = 'SAT12_LEGAL_HOLD_ACTIVE';
  end if;

  v_has_history :=
    exists (select 1 from public.listing_approvals a where a.revision_id = v_revision.id and a.property_id = v_property.id)
    or exists (select 1 from public.listing_badge_audit_log b where b.revision_id = v_revision.id and b.property_id = v_property.id)
    or exists (select 1 from public.enquiries e where e.property_revision_id_at_submission = v_revision.id and e.property_id = v_property.id)
    or exists (select 1 from public.property_revisions r2 where r2.replaces_revision_id = v_revision.id and r2.property_id = v_property.id)
    or (
      v_property.published_revision_id is null
      and (
        exists (select 1 from public.listing_badge_audit_log b where b.property_id = v_property.id)
        or exists (select 1 from public.listing_lifecycle_audit_log l where l.property_id = v_property.id)
      )
    );

  insert into public.storage_cleanup_queue (
    bucket_id, storage_path, property_id, revision_id, owner_id, reason, eligible_at
  )
  select
    'property-images',
    i.storage_path,
    v_property.id,
    v_revision.id,
    v_property.owner_id,
    case
      when v_has_history or v_property.published_revision_id is null then 'draft_discarded'
      else 'revision_deleted'
    end,
    now() + interval '30 days'
  from public.property_images i
  where i.revision_id = v_revision.id
  on conflict (storage_path) do nothing;

  get diagnostics v_queued_count = row_count;

  delete from public.property_images
  where revision_id = v_revision.id;

  if v_has_history then
    update public.property_revisions
    set discarded_at = now()
    where id = v_revision.id;

    return jsonb_build_object(
      'outcome', 'discarded',
      'revision_id', v_revision.id,
      'property_id', v_property.id,
      'property_deleted', false,
      'queued_images', v_queued_count
    );
  end if;

  delete from public.property_revisions
  where id = v_revision.id;

  if v_property.published_revision_id is null
    and not exists (select 1 from public.property_revisions r where r.property_id = v_property.id)
    and not exists (select 1 from public.listing_approvals a where a.property_id = v_property.id)
    and not exists (select 1 from public.listing_badge_audit_log b where b.property_id = v_property.id)
    and not exists (select 1 from public.listing_lifecycle_audit_log l where l.property_id = v_property.id)
    and not exists (select 1 from public.enquiries e where e.property_id = v_property.id)
  then
    delete from public.properties
    where id = v_property.id;
    v_property_deleted := true;
  end if;

  return jsonb_build_object(
    'outcome', 'deleted',
    'revision_id', v_revision.id,
    'property_id', v_property.id,
    'property_deleted', v_property_deleted,
    'queued_images', v_queued_count
  );
end;
$$;

create function public.list_eligible_storage_cleanup(p_limit integer default 50)
returns table (
  id uuid,
  storage_path text,
  property_id uuid,
  revision_id uuid,
  eligible_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare v_limit integer;
begin
  if not private.is_aal2_admin() then
    raise exception using errcode = '42501', message = 'SAT12_AAL2_ADMIN_REQUIRED';
  end if;

  v_limit := greatest(1, least(coalesce(p_limit, 50), 100));

  return query
  select q.id, q.storage_path, q.property_id, q.revision_id, q.eligible_at
  from public.storage_cleanup_queue q
  where q.bucket_id = 'property-images'
    and q.cleaned_at is null
    and q.eligible_at <= now()
    and not exists (select 1 from public.property_images i where i.storage_path = q.storage_path)
    and not exists (
      select 1 from public.legal_holds h
      where h.released_at is null
        and (
          (h.entity_kind = 'property' and h.entity_id = q.property_id)
          or (h.entity_kind = 'revision' and h.entity_id = q.revision_id)
        )
    )
  order by q.eligible_at asc
  limit v_limit;
end;
$$;

create function public.complete_storage_cleanup(
  p_queue_id uuid,
  p_succeeded boolean,
  p_error text default null
)
returns public.storage_cleanup_queue
language plpgsql
security definer
set search_path = ''
as $$
declare v_item public.storage_cleanup_queue;
begin
  if not private.is_aal2_admin() then
    raise exception using errcode = '42501', message = 'SAT12_AAL2_ADMIN_REQUIRED';
  end if;

  select * into v_item
  from public.storage_cleanup_queue
  where id = p_queue_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'SAT12_CLEANUP_ITEM_NOT_FOUND';
  end if;

  if v_item.cleaned_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_CLEANUP_ITEM_ALREADY_CLEANED';
  end if;

  if p_succeeded then
    if exists (
      select 1 from storage.objects o
      where o.bucket_id = v_item.bucket_id and o.name = v_item.storage_path
    ) then
      raise exception using errcode = 'P0001', message = 'SAT12_STORAGE_OBJECT_STILL_EXISTS';
    end if;

    update public.storage_cleanup_queue
    set cleaned_at = now(), last_error = null
    where id = p_queue_id
    returning * into v_item;
  else
    update public.storage_cleanup_queue
    set last_error = left(coalesce(nullif(trim(p_error), ''), 'STORAGE_DELETE_FAILED'), 500)
    where id = p_queue_id
    returning * into v_item;
  end if;

  insert into public.retention_audit_log (
    batch_id, entity_kind, entity_id, action, result, actor_id
  ) values (
    gen_random_uuid(),
    'storage_object',
    v_item.id,
    'storage_orphan_cleanup',
    case when p_succeeded then 'deleted' else 'retryable_error' end,
    (select auth.uid())
  );

  return v_item;
end;
$$;

revoke all on function public.discard_draft_revision(uuid) from public, anon;
revoke all on function public.list_eligible_storage_cleanup(integer) from public, anon;
revoke all on function public.complete_storage_cleanup(uuid, boolean, text) from public, anon;

grant execute on function public.discard_draft_revision(uuid) to authenticated;
grant execute on function public.list_eligible_storage_cleanup(integer) to authenticated;
grant execute on function public.complete_storage_cleanup(uuid, boolean, text) to authenticated;
