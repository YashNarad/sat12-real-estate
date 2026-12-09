-- Migration: Restrict public.submit_property_enquiry to service_role and accept trusted p_sender_id
-- Purpose: Close direct PostgREST RPC execution bypass using public publishable key,
-- while allowing the Next.js server action to pass the server-verified buyer identity (or NULL).
-- All public enquiry submissions must proceed through createEnquiryAction,
-- which enforces SAT12_ENQUIRIES_ENABLED, trusted Vercel client IP resolution,
-- HMAC tokenization, Upstash distributed rate limits, and server-side session authentication.

begin;

-- Drop previous 5-parameter overload if present
drop function if exists public.submit_property_enquiry(uuid, text, text, text, text);

-- Create hardened submit_property_enquiry with trusted p_sender_id parameter
create or replace function public.submit_property_enquiry(
  p_property_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_message text,
  p_sender_id uuid default null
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
  v_enquiry_id uuid;
begin
  if coalesce(current_setting('app.settings.enquiry_submissions_enabled', true), 'off') <> 'on' then
    raise exception using errcode = '55000', message = 'SAT12_ENQUIRY_BACKEND_UNAVAILABLE';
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

  if p_sender_id is null then
    raise exception using errcode = '23502', message = 'SAT12_ENQUIRY_SENDER_REQUIRED';
  end if;

  if not exists (select 1 from public.profiles where id = p_sender_id) then
    raise exception using errcode = '23503', message = 'SAT12_ENQUIRY_SENDER_NOT_FOUND';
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

  -- A single normalized-email lock serializes both the global hourly threshold
  -- and the narrower property/email duplicate check. Hash collisions can only
  -- serialize unrelated callers; they cannot weaken either limit.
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
    name, email, phone, message
  ) values (
    v_property.id, v_revision.id, p_sender_id, v_property.owner_id,
    trim(p_name), v_email, nullif(trim(p_phone), ''), trim(p_message)
  ) returning id into v_enquiry_id;
  return v_enquiry_id;
end;
$$;

-- Revoke execute on submit_property_enquiry from public, anon, and authenticated
revoke all on function public.submit_property_enquiry(uuid, text, text, text, text, uuid) from public, anon, authenticated;

-- Grant execute exclusively to service_role for trusted server-side execution
grant execute on function public.submit_property_enquiry(uuid, text, text, text, text, uuid) to service_role;

commit;
