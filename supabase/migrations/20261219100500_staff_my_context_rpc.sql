-- The standalone staff app (apps/staff) needs the logged-in staff_profiles
-- row plus its platform property id/name right after login, to know which
-- property's housekeeping_room_tasks/housekeeping_maintenance_tickets to
-- read. legacy_property_mapping and properties are both RLS-locked to the
-- admin (memberships) world -- a staff_profiles-only session has no
-- memberships row and so no has_property_access() -- so this is a small
-- SECURITY DEFINER read, same posture as current_staff_hotel_for_module():
-- scoped to the caller's own staff_profiles row via auth.uid(), nothing else.
create or replace function public.staff_my_context()
returns table (
  staff_id uuid,
  staff_name text,
  staff_role staff_role,
  department text,
  hotel_id uuid,
  property_id uuid,
  property_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select sp.id, sp.name, sp.role, sp.department::text, sp.hotel_id, m.platform_property_id, p.name
  from staff_profiles sp
  join legacy_property_mapping m on m.legacy_hotel_id = sp.hotel_id
  join properties p on p.id = m.platform_property_id
  where sp.auth_user_id = auth.uid()
    and sp.active
  limit 1;
$$;

revoke all on function public.staff_my_context() from public;
grant execute on function public.staff_my_context() to authenticated;
