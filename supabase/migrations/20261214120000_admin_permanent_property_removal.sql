alter table public.properties
  add column permanently_deleted_at timestamptz;

alter table public.storage_cleanup_queue
  drop constraint storage_cleanup_queue_reason_check,
  add constraint storage_cleanup_queue_reason_check
    check (reason in ('draft_discarded', 'revision_deleted', 'orphan_recorded', 'property_deleted'));

create table public.property_deletion_audit_log (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  deletion_mode text not null check (deletion_mode in ('hard_deleted', 'tombstoned')),
  reason text not null check (char_length(trim(reason)) between 3 and 1000),
  created_at timestamptz not null default now()
);

create index property_deletion_audit_property_idx
  on public.property_deletion_audit_log (property_id, created_at desc);

alter table public.property_deletion_audit_log enable row level security;

revoke all on table public.property_deletion_audit_log from public, anon, authenticated;

create policy "aal2 admins read property deletion audit"
on public.property_deletion_audit_log for select to authenticated
using (private.is_aal2_admin());

grant select on public.property_deletion_audit_log to authenticated;

create or replace function private.can_read_property(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.properties p
    join public.property_revisions r
      on r.id = p.published_revision_id
     and r.property_id = p.id
    where p.id = p_property_id
      and p.archived_at is null
      and p.permanently_deleted_at is null
      and r.status = 'published'
  )
  or exists (
    select 1
    from public.properties p
    where p.id = p_property_id
      and p.owner_id = (select auth.uid())
  )
  or private.is_admin();
$$;

create or replace function private.can_read_property_revision(p_revision_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.property_revisions r
    join public.properties p
      on p.id = r.property_id
     and p.published_revision_id = r.id
    where r.id = p_revision_id
      and p.archived_at is null
      and p.permanently_deleted_at is null
      and r.status = 'published'
  )
  or exists (
    select 1
    from public.property_revisions r
    join public.properties p on p.id = r.property_id
    where r.id = p_revision_id
      and p.owner_id = (select auth.uid())
  )
  or private.is_admin();
$$;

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
      and p.permanently_deleted_at is null
      and r.status in ('draft', 'rejected')
      and r.discarded_at is null
  );
$$;

create or replace function public.create_listing_revision(p_property_id uuid)
returns public.property_revisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property public.properties;
  v_source public.property_revisions;
  v_revision public.property_revisions;
begin
  if not private.is_owner_agent() then
    raise exception using errcode = '42501', message = 'SAT12_OWNER_REQUIRED';
  end if;
  select * into v_property from public.properties where id = p_property_id for update;
  if not found or v_property.owner_id <> (select auth.uid()) then
    raise exception using errcode = '42501', message = 'SAT12_PROPERTY_FORBIDDEN';
  end if;
  if v_property.permanently_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
  end if;
  if v_property.published_revision_id is null then
    raise exception using errcode = 'P0001', message = 'SAT12_NO_PUBLISHED_REVISION';
  end if;
  select * into strict v_source from public.property_revisions
    where id = v_property.published_revision_id and status = 'published';

  insert into public.property_revisions (
    property_id, revision_number, replaces_revision_id, title, description,
    listing_intent, property_type, price_inr, locality, city, state, postal_code,
    latitude, longitude, bedrooms, bathrooms, area_sq_ft, construction_status,
    rera_approved, rera_number, created_by
  ) values (
    v_property.id,
    (select coalesce(max(revision_number), 0) + 1 from public.property_revisions where property_id = v_property.id),
    v_source.id, v_source.title, v_source.description, v_source.listing_intent,
    v_source.property_type, v_source.price_inr, v_source.locality, v_source.city,
    v_source.state, v_source.postal_code, v_source.latitude, v_source.longitude,
    v_source.bedrooms, v_source.bathrooms, v_source.area_sq_ft,
    v_source.construction_status, v_source.rera_approved, v_source.rera_number,
    (select auth.uid())
  ) returning * into v_revision;

  return v_revision;
end;
$$;

create or replace function public.submit_listing(p_revision_id uuid)
returns public.property_revisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.property_revisions;
  v_deleted_at timestamptz;
begin
  select r.* into v_revision
  from public.property_revisions r
  join public.properties p on p.id = r.property_id
  where r.id = p_revision_id and p.owner_id = (select auth.uid())
  for update of r;
  if not found or not private.is_owner_agent() then
    raise exception using errcode = '42501', message = 'SAT12_REVISION_FORBIDDEN';
  end if;
  select p.permanently_deleted_at into v_deleted_at
  from public.properties p
  where p.id = v_revision.property_id;
  if v_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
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

create or replace function public.approve_listing(p_revision_id uuid, p_notes text default null)
returns public.property_revisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.property_revisions;
  v_property public.properties;
begin
  if not private.is_admin() then
    raise exception using errcode = '42501', message = 'SAT12_ADMIN_REQUIRED';
  end if;
  select * into v_revision from public.property_revisions where id = p_revision_id for update;
  if not found or v_revision.discarded_at is not null or v_revision.status <> 'submitted' then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_REVISION_STATE';
  end if;
  select * into strict v_property from public.properties where id = v_revision.property_id for update;
  if v_property.permanently_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
  end if;
  insert into public.listing_approvals (property_id, revision_id, reviewer_id, decision, notes, property_snapshot)
  values (v_revision.property_id, v_revision.id, (select auth.uid()), 'approved', nullif(trim(p_notes), ''), to_jsonb(v_revision));
  update public.property_revisions set status = 'approved', approved_at = now(), rejection_reason = null
    where id = p_revision_id returning * into v_revision;
  return v_revision;
end;
$$;

create or replace function public.reject_listing(p_revision_id uuid, p_notes text)
returns public.property_revisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.property_revisions;
  v_property public.properties;
begin
  if not private.is_admin() then
    raise exception using errcode = '42501', message = 'SAT12_ADMIN_REQUIRED';
  end if;
  if p_notes is null or char_length(trim(p_notes)) < 3 then
    raise exception using errcode = '23514', message = 'SAT12_REJECTION_NOTES_REQUIRED';
  end if;
  select * into v_revision from public.property_revisions where id = p_revision_id for update;
  if not found or v_revision.discarded_at is not null or v_revision.status <> 'submitted' then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_REVISION_STATE';
  end if;
  select * into strict v_property from public.properties where id = v_revision.property_id for update;
  if v_property.permanently_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
  end if;
  insert into public.listing_approvals (property_id, revision_id, reviewer_id, decision, notes, property_snapshot)
  values (v_revision.property_id, v_revision.id, (select auth.uid()), 'rejected', trim(p_notes), to_jsonb(v_revision));
  update public.property_revisions set status = 'rejected', rejection_reason = trim(p_notes), approved_at = null
    where id = p_revision_id returning * into v_revision;
  return v_revision;
end;
$$;

create or replace function public.publish_listing(p_revision_id uuid)
returns public.property_revisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.property_revisions;
  v_property public.properties;
begin
  if not private.is_admin() then
    raise exception using errcode = '42501', message = 'SAT12_ADMIN_REQUIRED';
  end if;
  select * into v_revision from public.property_revisions where id = p_revision_id for update;
  if not found or v_revision.status <> 'approved' or v_revision.discarded_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_REVISION_STATE';
  end if;
  select * into strict v_property from public.properties where id = v_revision.property_id for update;
  if v_property.permanently_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
  end if;
  if v_property.archived_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_ARCHIVED';
  end if;
  if v_property.published_revision_id is not null then
    update public.property_revisions set status = 'superseded'
      where id = v_property.published_revision_id and status = 'published';
  end if;
  update public.property_revisions set status = 'published', published_at = now()
    where id = p_revision_id returning * into v_revision;
  update public.properties set published_revision_id = p_revision_id where id = v_property.id;
  return v_revision;
end;
$$;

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

  if not found or v_property.permanently_deleted_at is not null or v_property.archived_at is not null then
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

create or replace function public.restore_listing(p_property_id uuid)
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

  if not found or v_property.permanently_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
  end if;

  if v_property.archived_at is null then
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

create or replace function public.submit_property_enquiry(
  p_property_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_message text,
  p_sender_id uuid default null,
  p_consent_accepted boolean default false,
  p_consent_policy_version text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property public.properties;
  v_revision public.property_revisions;
  v_email text := lower(trim(p_email));
  v_policy_version text := trim(coalesce(p_consent_policy_version, ''));
  v_enquiry_id uuid;
begin
  if coalesce(current_setting('app.settings.enquiry_submissions_enabled', true), 'off') <> 'on' then
    raise exception using errcode = '55000', message = 'SAT12_ENQUIRY_BACKEND_UNAVAILABLE';
  end if;

  if p_sender_id is null then
    raise exception using errcode = '42501', message = 'SAT12_ENQUIRY_SENDER_REQUIRED';
  end if;

  if coalesce(p_consent_accepted, false) is not true
     or char_length(v_policy_version) not between 3 and 64 then
    raise exception using errcode = '22023', message = 'SAT12_ENQUIRY_CONSENT_REQUIRED';
  end if;

  if p_name is null or p_email is null or p_message is null
     or char_length(trim(p_name)) not between 2 and 100
     or char_length(v_email) not between 3 and 320
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or (nullif(trim(p_phone), '') is not null and char_length(trim(p_phone)) not between 7 and 20)
     or (nullif(trim(p_phone), '') is not null and trim(p_phone) !~ '^[-0-9+().[:space:]]+$')
     or char_length(trim(p_message)) not between 10 and 2000 then
    raise exception using errcode = '22023', message = 'SAT12_ENQUIRY_INVALID';
  end if;

  select p.* into v_property
  from public.properties p
  where p.id = p_property_id
  for update;
  if not found
     or v_property.archived_at is not null
     or v_property.permanently_deleted_at is not null
     or v_property.published_revision_id is null then
    raise exception using errcode = 'P0002', message = 'SAT12_ENQUIRY_PROPERTY_UNAVAILABLE';
  end if;

  select r.* into v_revision
  from public.properties p
  join public.property_revisions r on p.published_revision_id = r.id
  where p.id = p_property_id
    and p.archived_at is null
    and p.permanently_deleted_at is null
    and r.status = 'published'
  for update of p, r;
  if not found then
    raise exception using errcode = 'P0002', message = 'SAT12_ENQUIRY_PROPERTY_UNAVAILABLE';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_email, 0));
  if exists (
    select 1 from public.enquiries e
    where e.property_id = p_property_id and lower(e.email) = v_email
      and e.created_at >= statement_timestamp() - interval '15 minutes'
  ) then
    raise exception using errcode = '23505', message = 'SAT12_ENQUIRY_DUPLICATE';
  end if;
  if (select count(*) from public.enquiries e where lower(e.email) = v_email and e.created_at >= statement_timestamp() - interval '1 hour') >= 3 then
    raise exception using errcode = '54000', message = 'SAT12_ENQUIRY_RATE_LIMITED';
  end if;

  insert into public.enquiries (
    property_id, property_revision_id_at_submission, sender_id, recipient_id,
    name, email, phone, message, consent_accepted_at, consent_policy_version
  ) values (
    v_property.id, v_revision.id, p_sender_id, v_property.owner_id,
    trim(p_name), v_email, nullif(trim(p_phone), ''), trim(p_message),
    statement_timestamp(), v_policy_version
  ) returning id into v_enquiry_id;

  return v_enquiry_id;
end;
$$;

revoke all on function public.submit_property_enquiry(uuid, text, text, text, text, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.submit_property_enquiry(uuid, text, text, text, text, uuid, boolean, text) to service_role;

create function public.permanently_delete_property(
  p_property_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property public.properties;
  v_reason text := trim(coalesce(p_reason, ''));
  v_has_history boolean;
  v_queued_count integer := 0;
begin
  if not private.is_aal2_admin() then
    raise exception using errcode = '42501', message = 'SAT12_AAL2_ADMIN_REQUIRED';
  end if;

  if char_length(v_reason) not between 3 and 1000 then
    raise exception using errcode = '22023', message = 'SAT12_DELETION_REASON_REQUIRED';
  end if;

  select * into v_property
  from public.properties
  where id = p_property_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'SAT12_PROPERTY_NOT_FOUND';
  end if;

  if v_property.permanently_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
  end if;

  if exists (
    select 1 from public.legal_holds h
    where h.released_at is null
      and (
        (h.entity_kind = 'property' and h.entity_id = v_property.id)
        or (
          h.entity_kind = 'revision'
          and exists (
            select 1 from public.property_revisions r
            where r.property_id = v_property.id and r.id = h.entity_id
          )
        )
        or (
          h.entity_kind = 'image'
          and exists (
            select 1 from public.property_images i
            join public.property_revisions r on r.id = i.revision_id
            where r.property_id = v_property.id and i.id = h.entity_id
          )
        )
        or (
          h.entity_kind = 'enquiry'
          and exists (
            select 1 from public.enquiries e
            where e.property_id = v_property.id and e.id = h.entity_id
          )
        )
        or (
          h.entity_kind = 'approval'
          and exists (
            select 1 from public.listing_approvals a
            where a.property_id = v_property.id and a.id = h.entity_id
          )
        )
      )
  ) then
    raise exception using errcode = '42501', message = 'SAT12_LEGAL_HOLD_ACTIVE';
  end if;

  perform 1
  from public.property_revisions
  where property_id = v_property.id
  for update;

  insert into public.storage_cleanup_queue (
    bucket_id, storage_path, property_id, revision_id, owner_id, reason, eligible_at
  )
  select
    'property-images',
    i.storage_path,
    v_property.id,
    i.revision_id,
    v_property.owner_id,
    'property_deleted',
    now() + interval '30 days'
  from public.property_images i
  join public.property_revisions r on r.id = i.revision_id
  where r.property_id = v_property.id
    and not exists (
      select 1 from public.property_images other
      join public.property_revisions other_rev on other_rev.id = other.revision_id
      where other.storage_path = i.storage_path
        and other_rev.property_id <> v_property.id
    )
  on conflict (storage_path) do nothing;

  get diagnostics v_queued_count = row_count;

  delete from public.property_images i
  using public.property_revisions r
  where i.revision_id = r.id
    and r.property_id = v_property.id;

  v_has_history :=
    exists (select 1 from public.enquiries e where e.property_id = v_property.id)
    or exists (select 1 from public.listing_approvals a where a.property_id = v_property.id)
    or exists (select 1 from public.listing_badge_audit_log b where b.property_id = v_property.id)
    or exists (select 1 from public.listing_lifecycle_audit_log l where l.property_id = v_property.id);

  if v_has_history then
    update public.property_revisions
    set discarded_at = coalesce(discarded_at, now())
    where property_id = v_property.id
      and status in ('draft', 'submitted', 'approved', 'rejected');

    update public.properties
    set
      archived_at = coalesce(archived_at, now()),
      permanently_deleted_at = now(),
      published_revision_id = null
    where id = v_property.id;

    insert into public.property_deletion_audit_log (
      property_id, owner_id, actor_id, deletion_mode, reason
    ) values (
      v_property.id, v_property.owner_id, (select auth.uid()), 'tombstoned', v_reason
    );

    return jsonb_build_object(
      'outcome', 'tombstoned',
      'property_id', v_property.id,
      'queued_images', v_queued_count
    );
  end if;

  insert into public.property_deletion_audit_log (
    property_id, owner_id, actor_id, deletion_mode, reason
  ) values (
    v_property.id, v_property.owner_id, (select auth.uid()), 'hard_deleted', v_reason
  );

  update public.properties
  set published_revision_id = null
  where id = v_property.id;

  update public.property_revisions
  set replaces_revision_id = null
  where property_id = v_property.id;

  delete from public.property_revisions
  where property_id = v_property.id;

  delete from public.properties
  where id = v_property.id;

  return jsonb_build_object(
    'outcome', 'hard_deleted',
    'property_id', v_property.id,
    'queued_images', v_queued_count
  );
end;
$$;

revoke all on function public.permanently_delete_property(uuid, text) from public, anon;
grant execute on function public.permanently_delete_property(uuid, text) to authenticated;

create function private.storage_cleanup_item_has_legal_hold(
  p_property_id uuid,
  p_revision_id uuid,
  p_storage_path text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.legal_holds h
    where h.released_at is null
      and (
        (h.entity_kind = 'property' and h.entity_id = p_property_id)
        or (h.entity_kind = 'revision' and h.entity_id = p_revision_id)
        or (
          h.entity_kind = 'image'
          and exists (
            select 1 from private.parse_property_image_path(p_storage_path) parsed
            where parsed.image_id = h.entity_id
          )
        )
        or (
          h.entity_kind = 'enquiry'
          and exists (
            select 1 from public.enquiries e
            where e.id = h.entity_id
              and (
                e.property_id = p_property_id
                or e.property_revision_id_at_submission = p_revision_id
              )
          )
        )
        or (
          h.entity_kind = 'approval'
          and exists (
            select 1 from public.listing_approvals a
            where a.id = h.entity_id
              and (
                a.property_id = p_property_id
                or a.revision_id = p_revision_id
              )
          )
        )
      )
  );
$$;

revoke all on function private.storage_cleanup_item_has_legal_hold(uuid, uuid, text) from public, anon, authenticated;

create or replace function private.can_retention_delete_property_image_object(p_name text)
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
        and not private.storage_cleanup_item_has_legal_hold(
          q.property_id,
          q.revision_id,
          q.storage_path
        )
    )
    and not exists (
      select 1 from public.property_images i
      where i.storage_path = p_name
    );
$$;

create or replace function public.list_eligible_storage_cleanup(p_limit integer default 50)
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
    and not private.storage_cleanup_item_has_legal_hold(
      q.property_id,
      q.revision_id,
      q.storage_path
    )
  order by q.eligible_at asc
  limit v_limit;
end;
$$;

create or replace function public.complete_storage_cleanup(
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

  if private.storage_cleanup_item_has_legal_hold(
    v_item.property_id,
    v_item.revision_id,
    v_item.storage_path
  ) then
    raise exception using errcode = '42501', message = 'SAT12_LEGAL_HOLD_ACTIVE';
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
