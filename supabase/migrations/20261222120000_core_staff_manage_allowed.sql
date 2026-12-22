-- create-staff-account is now called from Team (apps/web/src/pages/
-- TeamPage.tsx), not from any legacy Housekeeping/Room Request admin
-- screen -- that screen never called it either, and the one that used to
-- (modules/housekeeping's operators-page.tsx) never shipped it. Its own
-- authorization check, guest_requests_staff_manage_allowed(), requires
-- current_staff_active() -- the caller must themselves already have an
-- active staff_profiles row (20260827122600's own deliberate gate: a
-- staff member deactivated via the legacy toggle must lose roster
-- management even with a valid Core membership). A plain Team admin,
-- bridged into Core only (memberships/roles), normally has no
-- staff_profiles row at all, so that check always fails for them --
-- making the 'operatore' branch unreachable from Team in practice, the
-- same unreachability create-staff-account's embedded-hotel check itself
-- had before this file's sibling fix.
--
-- A new, narrower function rather than loosening
-- guest_requests_staff_manage_allowed() itself: that one is still
-- exercised by its own tests (030_guest_requests_staff_active_gate) and
-- its current_staff_active() gate is still exactly right for a legacy,
-- staff_profiles-bridged caller -- it's just the wrong gate for a caller
-- who was never in that world to begin with. core.staff.manage is already
-- the authority that matters (Core's own real permission), so this is
-- just that check, without assuming a staff_profiles row exists at all.
create function core_staff_manage_allowed(p_hotel_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from legacy_property_mapping m
    join properties p on p.id = m.platform_property_id
    where m.legacy_hotel_id = p_hotel_id
      and (has_permission(p.id, 'core.staff.manage') or has_organization_permission(p.organization_id, 'core.staff.manage'))
  );
$$;

revoke all on function core_staff_manage_allowed(uuid) from public;
grant execute on function core_staff_manage_allowed(uuid) to authenticated;
