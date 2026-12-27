-- housekeeping_message_recipient_profiles' first two branches both require
-- a row to exist (property_staff_details for Core, staff_profiles for
-- staff.homisuite) tagged with the target department (or matching when
-- the target is null). An admin/manager account typically has neither --
-- they oversee the property, they aren't tagged into one operational
-- department -- so they silently never received ANY housekeeping_messages
-- push, "a tutti" included. This was found while wiring maintenance
-- ticket escalation, whose whole point is to reach whoever can order
-- parts or call an external company -- usually the property's admin, not
-- necessarily anyone with housekeeping_department set at all. Mirrors the
-- existing core_admin_like clause in housekeeping_push_recipient_profiles
-- (guest_requests' own push resolver): any active membership with
-- role.rank >= 30 at this property or its organization, independent of
-- department tagging.
create or replace function housekeeping_message_recipient_profiles(
  p_property_id uuid,
  p_target_department department default null,
  p_exclude_profile_id uuid default null
)
returns table (profile_id uuid)
language sql
security definer
stable
set search_path = public
as $$
  select psd.profile_id
  from property_staff_details psd
  where psd.property_id = p_property_id
    and psd.employment_status = 'active'
    and (p_target_department is null or psd.housekeeping_department = p_target_department)
    and (p_exclude_profile_id is null or psd.profile_id <> p_exclude_profile_id)
  union
  select sp.auth_user_id
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where lm.platform_property_id = p_property_id
    and sp.active
    and (p_target_department is null or sp.department = p_target_department)
    and (p_exclude_profile_id is null or sp.auth_user_id <> p_exclude_profile_id)
  union
  select mem.profile_id
  from memberships mem
  join roles r on r.id = mem.role_id
  join properties p on p.id = p_property_id
  where mem.status = 'active'
    and r.rank >= 30
    and (mem.property_id = p_property_id or mem.organization_id = p.organization_id)
    and (p_exclude_profile_id is null or mem.profile_id <> p_exclude_profile_id);
$$;
