-- Migration: Remove mandatory AAL2 MFA requirement for administrators
-- Scope: Database authorization helper private.is_aal2_admin()
-- Status: Local migration draft (do not apply directly without approval)

begin;

-- Update private.is_aal2_admin() directly to verify the authoritative admin role
-- without requiring an AAL2 assurance level in auth.jwt().
create or replace function private.is_aal2_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_role() = 'admin', false);
$$;

-- Ensure execution privileges remain strictly constrained to authenticated callers
revoke all on function private.is_aal2_admin() from public, anon;
grant execute on function private.is_aal2_admin() to authenticated;

commit;
