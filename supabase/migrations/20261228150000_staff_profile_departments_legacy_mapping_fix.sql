-- staff_profile_departments' own select/write RLS policies inlined a join
-- through legacy_property_mapping directly in the policy expression --
-- but that table has no grants to `authenticated` at all (by design,
-- see e.g. 20260917120000's own comment: "legacy_property_mapping itself
-- has no policies for authenticated/anon at all -- only SECURITY DEFINER
-- functions may read it"). An RLS predicate runs as the CALLING role, not
-- a definer, so any table it references directly needs its own grant --
-- unlike a SECURITY DEFINER function's body, which bypasses RLS/grants on
-- what it touches. This went unnoticed until a real staff.homisuite (PIN
-- account) session hit it live: "permission denied for table
-- legacy_property_mapping" on the very first read of its own reparti.
-- Fixed by bridging through a small SECURITY DEFINER helper instead of
-- inlining the join, the same shape housekeeping_staff_property_access()
-- itself already uses for exactly this bridge.

begin;

create function staff_profile_platform_property_id(p_staff_profile_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select lm.platform_property_id
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where sp.id = p_staff_profile_id
  limit 1;
$$;

revoke all on function staff_profile_platform_property_id(uuid) from public;
grant execute on function staff_profile_platform_property_id(uuid) to authenticated;

drop policy staff_profile_departments_select on staff_profile_departments;
create policy staff_profile_departments_select on staff_profile_departments for select to authenticated
  using (
    has_permission(staff_profile_platform_property_id(staff_profile_id), 'housekeeping.view')
    or housekeeping_staff_property_access(staff_profile_platform_property_id(staff_profile_id))
    or staff_profile_platform_property_id(staff_profile_id) in (select staff_identity_property_ids((select auth.uid())))
  );

drop policy staff_profile_departments_write on staff_profile_departments;
create policy staff_profile_departments_write on staff_profile_departments for all to authenticated
  using (has_permission(staff_profile_platform_property_id(staff_profile_id), 'housekeeping.manage'))
  with check (has_permission(staff_profile_platform_property_id(staff_profile_id), 'housekeeping.manage'));

commit;
