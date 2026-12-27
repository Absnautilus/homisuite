-- sender_profile_id on housekeeping_messages needs the caller's own
-- auth.users.id (what Core calls profile_id) -- staff_my_context already
-- runs as this exact staff_profiles row's SECURITY DEFINER lookup, so
-- returning it here avoids a second client-side auth.getUser() round trip
-- on every message sent.
drop function if exists public.staff_my_context();

create function public.staff_my_context()
returns table (
  staff_id uuid,
  staff_name text,
  staff_role staff_role,
  department text,
  hotel_id uuid,
  property_id uuid,
  property_name text,
  auth_user_id uuid
)
language sql
stable
security definer
set search_path = public
as $$
  select sp.id, sp.name, sp.role, sp.department::text, sp.hotel_id, m.platform_property_id, p.name, sp.auth_user_id
  from staff_profiles sp
  join legacy_property_mapping m on m.legacy_hotel_id = sp.hotel_id
  join properties p on p.id = m.platform_property_id
  where sp.auth_user_id = auth.uid()
    and sp.active
  limit 1;
$$;

revoke all on function public.staff_my_context() from public;
grant execute on function public.staff_my_context() to authenticated;
