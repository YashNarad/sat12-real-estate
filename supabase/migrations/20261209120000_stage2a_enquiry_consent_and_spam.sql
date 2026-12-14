alter table public.enquiries
  add column consent_accepted_at timestamptz,
  add column consent_policy_version text check (
    consent_policy_version is null
    or char_length(trim(consent_policy_version)) between 3 and 64
  ),
  add column is_spam boolean not null default false,
  add column spam_marked_at timestamptz,
  add column spam_marked_by uuid references public.profiles (id) on delete restrict;

create index enquiries_is_spam_created_idx
  on public.enquiries (is_spam, created_at desc);

drop function if exists public.submit_property_enquiry(uuid, text, text, text, text);
drop function if exists public.submit_property_enquiry(uuid, text, text, text, text, uuid);

create function public.submit_property_enquiry(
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
  if not found or v_property.archived_at is not null or v_property.published_revision_id is null then
    raise exception using errcode = 'P0002', message = 'SAT12_ENQUIRY_PROPERTY_UNAVAILABLE';
  end if;

  select r.* into v_revision
  from public.properties p
  join public.property_revisions r on p.published_revision_id = r.id
  where p.id = p_property_id and p.archived_at is null and r.status = 'published'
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

create function public.set_enquiry_spam(
  p_enquiry_id uuid,
  p_is_spam boolean
)
returns public.enquiries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enquiry public.enquiries;
begin
  if not private.is_aal2_admin() then
    raise exception using errcode = '42501', message = 'SAT12_AAL2_ADMIN_REQUIRED';
  end if;

  select * into v_enquiry
  from public.enquiries
  where id = p_enquiry_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'SAT12_ENQUIRY_NOT_FOUND';
  end if;

  update public.enquiries
  set
    is_spam = coalesce(p_is_spam, false),
    spam_marked_at = case when coalesce(p_is_spam, false) then statement_timestamp() else null end,
    spam_marked_by = case when coalesce(p_is_spam, false) then (select auth.uid()) else null end
  where id = p_enquiry_id
  returning * into v_enquiry;

  return v_enquiry;
end;
$$;

revoke all on function public.submit_property_enquiry(uuid, text, text, text, text, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.set_enquiry_spam(uuid, boolean) from public, anon;

grant execute on function public.submit_property_enquiry(uuid, text, text, text, text, uuid, boolean, text) to service_role;
grant execute on function public.set_enquiry_spam(uuid, boolean) to authenticated;
