-- Messaggi is meant to be hotel-wide (see 20261228120000's own header),
-- but the reparti/mansioni tables' own read policies (written when
-- "reparto" was still a Housekeeping-only concept) only ever admitted
-- has_permission(...,'housekeeping.view') or housekeeping_staff_property_
-- access(...) -- both module-specific. A Core member with no Housekeeping
-- access, or a PIN account whose property never enabled the Housekeeping
-- module, could not even read `departments` to learn their own channels,
-- which silently broke the Messaggi module's hotel-wide promise for them.
-- Widened (additively, read-only -- write/admin policies are untouched and
-- stay Housekeeping-manage-gated for now, since reparti management still
-- lives in that module's own admin screen) the same way housekeeping_
-- messages' own policies were widened: anyone with active staff status at
-- the property at all, via staff_identity_property_ids().

begin;

drop policy departments_select on departments;
create policy departments_select on departments for select to authenticated
  using (
    has_permission(property_id, 'housekeeping.view')
    or housekeeping_staff_property_access(property_id)
    or property_id in (select staff_identity_property_ids((select auth.uid())))
  );

drop policy job_title_departments_select on job_title_departments;
create policy job_title_departments_select on job_title_departments for select to authenticated
  using (
    exists (
      select 1 from property_job_titles jt
      where jt.id = job_title_id
        and (
          has_permission(jt.property_id, 'housekeeping.view')
          or housekeeping_staff_property_access(jt.property_id)
          or jt.property_id in (select staff_identity_property_ids((select auth.uid())))
        )
    )
  );

drop policy property_staff_departments_select on property_staff_departments;
create policy property_staff_departments_select on property_staff_departments for select to authenticated
  using (
    has_permission(property_id, 'housekeeping.view')
    or housekeeping_staff_property_access(property_id)
    or property_id in (select staff_identity_property_ids((select auth.uid())))
  );

drop policy staff_profile_departments_select on staff_profile_departments;
create policy staff_profile_departments_select on staff_profile_departments for select to authenticated
  using (
    exists (
      select 1 from staff_profiles sp
      join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
      where sp.id = staff_profile_id
        and (
          has_permission(lm.platform_property_id, 'housekeeping.view')
          or housekeeping_staff_property_access(lm.platform_property_id)
          or lm.platform_property_id in (select staff_identity_property_ids((select auth.uid())))
        )
    )
  );

commit;
