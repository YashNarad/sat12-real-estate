begin;

alter table public.property_revisions
  add column contact_name text check (
    contact_name is null
    or char_length(trim(contact_name)) between 2 and 100
  );

grant update (contact_name) on public.property_revisions to authenticated;

create table public.property_revision_contacts (
  revision_id uuid primary key references public.property_revisions (id) on delete cascade,
  contact_phone text not null check (contact_phone ~ '^\+91[6-9][0-9]{9}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.property_revision_contacts enable row level security;
revoke all on table public.property_revision_contacts from public, anon, authenticated;

create table public.phone_reveal_rate_limits (
  id bigserial primary key,
  visitor_hash text not null check (char_length(visitor_hash) between 32 and 128),
  property_id uuid not null,
  created_at timestamptz not null default statement_timestamp()
);

create index phone_reveal_rate_limits_visitor_property_idx
  on public.phone_reveal_rate_limits (visitor_hash, property_id, created_at desc);

create index phone_reveal_rate_limits_visitor_idx
  on public.phone_reveal_rate_limits (visitor_hash, created_at desc);

alter table public.phone_reveal_rate_limits enable row level security;
revoke all on table public.phone_reveal_rate_limits from public, anon, authenticated;

create function private.normalize_indian_mobile(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_cleaned text;
begin
  if p_phone is null then
    return null;
  end if;
  v_cleaned := regexp_replace(trim(p_phone), '[\s\-().]+', '', 'g');
  if v_cleaned ~ '^\+91[6-9][0-9]{9}$' then
    return v_cleaned;
  elsif v_cleaned ~ '^91[6-9][0-9]{9}$' then
    return '+' || v_cleaned;
  elsif v_cleaned ~ '^[6-9][0-9]{9}$' then
    return '+91' || v_cleaned;
  end if;
  return null;
end;
$$;

revoke all on function private.normalize_indian_mobile(text) from public, anon, authenticated;

create function public.upsert_revision_contact(
  p_revision_id uuid,
  p_contact_name text,
  p_contact_phone text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision public.property_revisions;
  v_property public.properties;
  v_name text := trim(coalesce(p_contact_name, ''));
  v_phone text := private.normalize_indian_mobile(p_contact_phone);
begin
  if not private.is_owner_agent() then
    raise exception using errcode = '42501', message = 'SAT12_OWNER_REQUIRED';
  end if;

  if char_length(v_name) not between 2 and 100 then
    raise exception using errcode = '22023', message = 'SAT12_CONTACT_NAME_INVALID';
  end if;

  if v_phone is null then
    raise exception using errcode = '22023', message = 'SAT12_CONTACT_PHONE_INVALID';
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

  if v_property.permanently_deleted_at is not null then
    raise exception using errcode = 'P0001', message = 'SAT12_PROPERTY_PERMANENTLY_DELETED';
  end if;

  if v_revision.discarded_at is not null or v_revision.status not in ('draft', 'rejected') then
    raise exception using errcode = 'P0001', message = 'SAT12_STALE_REVISION_STATE';
  end if;

  update public.property_revisions
  set contact_name = v_name
  where id = v_revision.id;

  insert into public.property_revision_contacts (revision_id, contact_phone)
  values (v_revision.id, v_phone)
  on conflict (revision_id) do update
    set contact_phone = excluded.contact_phone,
        updated_at = now();
end;
$$;

create function public.get_owner_revision_contact(p_revision_id uuid)
returns table (
  contact_name text,
  contact_phone text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_owner_agent() then
    raise exception using errcode = '42501', message = 'SAT12_OWNER_REQUIRED';
  end if;

  return query
  select r.contact_name, c.contact_phone
  from public.property_revisions r
  join public.properties p on p.id = r.property_id
  left join public.property_revision_contacts c on c.revision_id = r.id
  where r.id = p_revision_id
    and p.owner_id = (select auth.uid());
end;
$$;

create function public.get_admin_revision_contact(p_revision_id uuid)
returns table (
  contact_name text,
  contact_phone text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_aal2_admin() then
    raise exception using errcode = '42501', message = 'SAT12_AAL2_ADMIN_REQUIRED';
  end if;

  return query
  select r.contact_name, c.contact_phone
  from public.property_revisions r
  left join public.property_revision_contacts c on c.revision_id = r.id
  where r.id = p_revision_id;
end;
$$;

create function public.reveal_published_property_contact(
  p_property_id uuid,
  p_visitor_hash text
)
returns table (
  contact_name text,
  contact_phone text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visitor_hash text := trim(coalesce(p_visitor_hash, ''));
  v_contact_name text;
  v_contact_phone text;
begin
  if p_property_id is null or char_length(v_visitor_hash) not between 32 and 128 then
    raise exception using errcode = '22023', message = 'SAT12_PHONE_REVEAL_INVALID';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_visitor_hash || ':' || p_property_id::text, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_visitor_hash, 0)
  );

  if (
    select count(*)
    from public.phone_reveal_rate_limits l
    where l.visitor_hash = v_visitor_hash
      and l.property_id = p_property_id
      and l.created_at >= statement_timestamp() - interval '10 minutes'
  ) >= 5 then
    raise exception using errcode = '54000', message = 'SAT12_PHONE_REVEAL_RATE_LIMITED';
  end if;

  if (
    select count(*)
    from public.phone_reveal_rate_limits l
    where l.visitor_hash = v_visitor_hash
      and l.created_at >= statement_timestamp() - interval '1 hour'
  ) >= 20 then
    raise exception using errcode = '54000', message = 'SAT12_PHONE_REVEAL_RATE_LIMITED';
  end if;

  select r.contact_name, c.contact_phone
  into v_contact_name, v_contact_phone
  from public.properties p
  join public.property_revisions r
    on r.id = p.published_revision_id
   and r.property_id = p.id
  join public.property_revision_contacts c
    on c.revision_id = r.id
  where p.id = p_property_id
    and p.archived_at is null
    and p.permanently_deleted_at is null
    and r.status = 'published'
    and r.discarded_at is null;

  if not found or v_contact_phone is null then
    raise exception using errcode = 'P0002', message = 'SAT12_CONTACT_NOT_FOUND';
  end if;

  insert into public.phone_reveal_rate_limits (visitor_hash, property_id)
  values (v_visitor_hash, p_property_id);

  delete from public.phone_reveal_rate_limits
  where created_at < statement_timestamp() - interval '2 hours';

  return query select v_contact_name, v_contact_phone;
end;
$$;

create or replace function public.create_draft_listing(p_listing jsonb)
returns public.property_revisions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property public.properties;
  v_revision public.property_revisions;
  v_contact_name text := nullif(trim(coalesce(p_listing ->> 'contact_name', '')), '');
  v_contact_phone text := nullif(trim(coalesce(p_listing ->> 'contact_phone', '')), '');
  v_normalized_phone text;
begin
  if not private.is_owner_agent() then
    raise exception using errcode = '42501', message = 'SAT12_OWNER_REQUIRED';
  end if;

  if v_contact_name is not null and char_length(v_contact_name) not between 2 and 100 then
    raise exception using errcode = '22023', message = 'SAT12_CONTACT_NAME_INVALID';
  end if;

  if v_contact_phone is not null then
    v_normalized_phone := private.normalize_indian_mobile(v_contact_phone);
    if v_normalized_phone is null then
      raise exception using errcode = '22023', message = 'SAT12_CONTACT_PHONE_INVALID';
    end if;
  end if;

  insert into public.properties (owner_id, slug)
  values ((select auth.uid()), p_listing ->> 'slug')
  returning * into v_property;

  insert into public.property_revisions (
    property_id, revision_number, title, description, listing_intent,
    property_type, price_inr, locality, city, state, postal_code, latitude,
    longitude, bedrooms, bathrooms, area_sq_ft, construction_status,
    rera_approved, rera_number, contact_name, created_by
  ) values (
    v_property.id, 1, p_listing ->> 'title', coalesce(p_listing ->> 'description', ''),
    (p_listing ->> 'listing_intent')::public.listing_intent,
    (p_listing ->> 'property_type')::public.property_type,
    (p_listing ->> 'price_inr')::bigint, p_listing ->> 'locality',
    coalesce(p_listing ->> 'city', 'Nagpur'), coalesce(p_listing ->> 'state', 'Maharashtra'),
    nullif(p_listing ->> 'postal_code', ''), (p_listing ->> 'latitude')::double precision,
    (p_listing ->> 'longitude')::double precision, (p_listing ->> 'bedrooms')::smallint,
    (p_listing ->> 'bathrooms')::smallint, (p_listing ->> 'area_sq_ft')::integer,
    (p_listing ->> 'construction_status')::public.construction_status,
    coalesce((p_listing ->> 'rera_approved')::boolean, false),
    nullif(p_listing ->> 'rera_number', ''),
    v_contact_name,
    (select auth.uid())
  ) returning * into v_revision;

  if v_normalized_phone is not null then
    insert into public.property_revision_contacts (revision_id, contact_phone)
    values (v_revision.id, v_normalized_phone);
  end if;

  return v_revision;
end;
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
  v_source_phone text;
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
    rera_approved, rera_number, contact_name, created_by
  ) values (
    v_property.id,
    (select coalesce(max(revision_number), 0) + 1 from public.property_revisions where property_id = v_property.id),
    v_source.id, v_source.title, v_source.description, v_source.listing_intent,
    v_source.property_type, v_source.price_inr, v_source.locality, v_source.city,
    v_source.state, v_source.postal_code, v_source.latitude, v_source.longitude,
    v_source.bedrooms, v_source.bathrooms, v_source.area_sq_ft,
    v_source.construction_status, v_source.rera_approved, v_source.rera_number,
    v_source.contact_name, (select auth.uid())
  ) returning * into v_revision;

  select c.contact_phone into v_source_phone
  from public.property_revision_contacts c
  where c.revision_id = v_source.id;

  if v_source_phone is not null then
    insert into public.property_revision_contacts (revision_id, contact_phone)
    values (v_revision.id, v_source_phone);
  end if;

  return v_revision;
end;
$$;

revoke all on function public.upsert_revision_contact(uuid, text, text) from public, anon;
grant execute on function public.upsert_revision_contact(uuid, text, text) to authenticated;

revoke all on function public.get_owner_revision_contact(uuid) from public, anon;
grant execute on function public.get_owner_revision_contact(uuid) to authenticated;

revoke all on function public.get_admin_revision_contact(uuid) from public, anon;
grant execute on function public.get_admin_revision_contact(uuid) to authenticated;

revoke all on function public.reveal_published_property_contact(uuid, text) from public, anon, authenticated;
grant execute on function public.reveal_published_property_contact(uuid, text) to service_role;

create function private.purge_contacts_on_property_tombstone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.permanently_deleted_at is null and new.permanently_deleted_at is not null then
    delete from public.property_revision_contacts c
    using public.property_revisions r
    where c.revision_id = r.id
      and r.property_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function private.purge_contacts_on_property_tombstone() from public, anon, authenticated;

create trigger purge_contacts_on_property_tombstone
after update of permanently_deleted_at on public.properties
for each row execute function private.purge_contacts_on_property_tombstone();

commit;
