-- Step 2 of docs/guest-lifecycle.md: bring reservations (and the guests
-- table step 1 added) up to the same dual-policy standard rooms/stays
-- already moved to (see rooms_core_rooms_manage_*/stays_core_stays_manage_*
-- policies) -- a real Core property_admin/manager/organization_admin who
-- was never bridged into legacy staff_profiles has no current_staff_hotel()
-- at all, so the existing current_staff_hotel()+current_staff_manages_
-- front_desk() policies alone would silently block the very people the new
-- Core reservations page is for. Both policy sets stay: this is additive,
-- never a replacement (same rule hotel-core-rooms-stays.md states for
-- rooms/stays).
--
-- No module_id: like core.rooms.*/core.stays.*, reservations/guest
-- visibility isn't gated behind an add-on module entitlement.
insert into permissions (slug, module_id) values
  ('core.reservations.read', null),
  ('core.reservations.manage', null);

-- Same four roles as core.stays.read/core.stays.manage (manager,
-- organization_admin, property_admin, receptionist) -- reservations are a
-- front-desk concern, not a step above or below stays.
insert into role_permissions (role_id, permission_id)
select r.id, p.id
from roles r
cross join permissions p
where r.slug in ('manager', 'organization_admin', 'property_admin', 'receptionist')
  and p.slug in ('core.reservations.read', 'core.reservations.manage');

create policy reservations_core_reservations_read_select on public.reservations
  for select
  using (
    profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.read')
    or platform_operational_read_allowed(legacy_hotel_property_id(hotel_id))
  );

create policy reservations_core_reservations_manage_insert on public.reservations
  for insert
  with check (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'));

create policy reservations_core_reservations_manage_update on public.reservations
  for update
  using (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'))
  with check (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'));

create policy reservations_core_reservations_manage_delete on public.reservations
  for delete
  using (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'));

-- Same extension for guests (step 1's table): the Core reservations page
-- reads/writes guest contacts alongside the reservation itself, so it
-- needs the same non-legacy-staff path.
create policy guests_core_reservations_read_select on public.guests
  for select
  using (
    profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.read')
    or platform_operational_read_allowed(legacy_hotel_property_id(hotel_id))
  );

create policy guests_core_reservations_manage_insert on public.guests
  for insert
  with check (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'));

create policy guests_core_reservations_manage_update on public.guests
  for update
  using (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'))
  with check (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'));

create policy guests_core_reservations_manage_delete on public.guests
  for delete
  using (profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.manage'));
