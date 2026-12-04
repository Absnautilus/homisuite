-- Fase 1 step 4 (docs/hotel-core-rooms-stays.md "Safe delivery sequence",
-- final step): retire the interim rooms/stays RLS policies that granted
-- access via the coarse core.property.manage/core.staff.manage permissions
-- (20261109180000, 20261109213000, 20261109214500) -- left in place,
-- untouched, when 20261129130000 (Fase 1 step 1) added the doc's own
-- proposed granular core.rooms.read/manage and core.stays.read/manage
-- policies alongside them.
--
-- Confirmed safe against the live project before writing this migration:
-- every role holding core.property.manage or core.staff.manage already
-- holds the matching granular permission(s) (manager/property_admin/
-- organization_admin: rooms.manage+stays.manage; receptionist never held
-- either coarse permission to begin with), and no membership_permission_grants
-- row grants core.property.manage/core.staff.manage without the
-- corresponding granular grant. Nobody loses access.
begin;

drop policy rooms_core_property_manage_select on public.rooms;
drop policy rooms_core_property_manage_insert on public.rooms;
drop policy rooms_core_property_manage_update on public.rooms;
drop policy rooms_core_property_manage_delete on public.rooms;
drop policy rooms_core_staff_manage_select on public.rooms;
drop policy rooms_core_staff_manage_insert on public.rooms;
drop policy rooms_core_staff_manage_update on public.rooms;
drop policy rooms_core_staff_manage_delete on public.rooms;

drop policy stays_core_property_manage_select on public.stays;
drop policy stays_core_property_manage_insert on public.stays;
drop policy stays_core_property_manage_update on public.stays;
drop policy stays_core_property_manage_delete on public.stays;
drop policy stays_core_staff_manage_select on public.stays;
drop policy stays_core_staff_manage_insert on public.stays;
drop policy stays_core_staff_manage_update on public.stays;

commit;
