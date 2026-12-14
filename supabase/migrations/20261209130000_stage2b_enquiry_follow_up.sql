alter table public.enquiries
  add column contacted_at timestamptz;

create or replace function public.update_enquiry_status(
  p_enquiry_id uuid,
  p_status public.enquiry_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enquiry public.enquiries;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'SAT12_AUTH_REQUIRED';
  end if;
  if p_status not in ('new', 'contacted', 'closed') then
    raise exception using errcode = '22023', message = 'SAT12_ENQUIRY_STATUS_INVALID';
  end if;
  select * into v_enquiry from public.enquiries where id = p_enquiry_id for update;
  if not found or not (
    (
      v_enquiry.recipient_id = (select auth.uid())
      and private.is_owner_agent()
    )
    or private.is_aal2_admin()
  ) then
    raise exception using errcode = '42501', message = 'SAT12_ENQUIRY_FORBIDDEN';
  end if;
  update public.enquiries
  set
    status = p_status,
    contacted_at = case
      when p_status = 'contacted' then coalesce(contacted_at, statement_timestamp())
      else contacted_at
    end,
    closed_at = case
      when p_status = 'closed' then statement_timestamp()
      else null
    end
  where id = p_enquiry_id;
end;
$$;

create table public.enquiry_notes (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references public.enquiries (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete restrict,
  note text not null check (char_length(trim(note)) between 2 and 2000),
  created_at timestamptz not null default now()
);

create index enquiry_notes_enquiry_created_idx
  on public.enquiry_notes (enquiry_id, created_at desc);

alter table public.enquiry_notes enable row level security;

revoke all on table public.enquiry_notes from public, anon, authenticated;

create policy "recipients and aal2 admins read enquiry notes"
on public.enquiry_notes for select to authenticated
using (
  exists (
    select 1
    from public.enquiries e
    where e.id = enquiry_notes.enquiry_id
      and (
        (
          e.recipient_id = (select auth.uid())
          and private.is_owner_agent()
        )
        or private.is_aal2_admin()
      )
  )
);

grant select on public.enquiry_notes to authenticated;

create function public.add_enquiry_note(
  p_enquiry_id uuid,
  p_note text
)
returns public.enquiry_notes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enquiry public.enquiries;
  v_note text := trim(coalesce(p_note, ''));
  v_created public.enquiry_notes;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'SAT12_AUTH_REQUIRED';
  end if;

  if char_length(v_note) not between 2 and 2000 then
    raise exception using errcode = '22023', message = 'SAT12_ENQUIRY_NOTE_INVALID';
  end if;

  select * into v_enquiry
  from public.enquiries
  where id = p_enquiry_id
  for update;

  if not found or not (
    (
      v_enquiry.recipient_id = (select auth.uid())
      and private.is_owner_agent()
    )
    or private.is_aal2_admin()
  ) then
    raise exception using errcode = '42501', message = 'SAT12_ENQUIRY_FORBIDDEN';
  end if;

  insert into public.enquiry_notes (
    enquiry_id,
    author_id,
    note
  ) values (
    v_enquiry.id,
    (select auth.uid()),
    v_note
  )
  returning * into v_created;

  return v_created;
end;
$$;

revoke all on function public.add_enquiry_note(uuid, text) from public, anon;
grant execute on function public.add_enquiry_note(uuid, text) to authenticated;
