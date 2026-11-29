-- Hotel Core rooms/stays — Fase 1 step 1 (docs/hotel-core-rooms-stays.md
-- "Safe delivery sequence", step 1: "introduce property-scoped Core
-- room/stay services and authorization").
--
-- 20261109180000/213000/214500 already added RLS for rooms/stays, but as an
-- "interim compatibility grant" on the existing coarse core.property.manage/
-- core.staff.manage permissions -- not the doc's own proposed granular
-- core.rooms.read/manage, core.stays.read/manage. This migration adds those,
-- additively (the interim policies are left in place, untouched): a
-- receptionist today has NO Core access to rooms/stays at all (confirmed by
-- supabase/tests/091_hotel_core_rooms_stays.test.sql's own assertions,
-- updated alongside this migration) -- only core.staff.manage-holders
-- (manager and above) do. That is the real gap Fase 1 closes first.
--
-- Also wires in: Platform Admin operational read-only access (same
-- platform_operational_read_allowed() primitive already used by Turni/Dining
-- -- not reinvented), and the narrowest impersonated write that proves the
-- mechanism end to end for this module, mirroring
-- platform_impersonated_complete_guest_request()'s exact shape.
begin;

-- ---------------------------------------------------------------------------
-- Capabilities
-- ---------------------------------------------------------------------------
insert into permissions (slug, module_id) values
  ('core.rooms.read', null),
  ('core.rooms.manage', null),
  ('core.stays.read', null),
  ('core.stays.manage', null)
on conflict (slug) do nothing;

-- Receptionist: day-to-day front desk work (view rooms, check guests in/out)
-- but not room-inventory management, same split smart_inbox.view/.manage
-- already uses. manager and above get every capability, same as they
-- already do via the interim core.staff.manage/core.property.manage grant.
insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r, permissions p
where (r.slug, p.slug) in (
  ('receptionist', 'core.rooms.read'),
  ('receptionist', 'core.stays.read'),
  ('receptionist', 'core.stays.manage'),
  ('manager', 'core.rooms.read'),
  ('manager', 'core.rooms.manage'),
  ('manager', 'core.stays.read'),
  ('manager', 'core.stays.manage'),
  ('property_admin', 'core.rooms.read'),
  ('property_admin', 'core.rooms.manage'),
  ('property_admin', 'core.stays.read'),
  ('property_admin', 'core.stays.manage'),
  ('organization_admin', 'core.rooms.read'),
  ('organization_admin', 'core.rooms.manage'),
  ('organization_admin', 'core.stays.read'),
  ('organization_admin', 'core.stays.manage')
)
on conflict (role_id, permission_id) do nothing;

-- ---------------------------------------------------------------------------
-- RLS — granular capability, additive alongside the existing interim
-- policies (never replacing them in this PR). SELECT also admits Platform
-- Admin's existing operational-session read access; INSERT/UPDATE/DELETE
-- never do -- "Admin Master ordinary operational view cannot perform
-- unapproved writes" (doc's own acceptance test).
-- ---------------------------------------------------------------------------
create policy rooms_core_rooms_read_select on public.rooms
for select to authenticated
using (
  public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.rooms.read')
  or public.platform_operational_read_allowed(public.legacy_hotel_property_id(hotel_id))
);
create policy rooms_core_rooms_manage_insert on public.rooms
for insert to authenticated
with check (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.rooms.manage'));
create policy rooms_core_rooms_manage_update on public.rooms
for update to authenticated
using (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.rooms.manage'))
with check (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.rooms.manage'));
create policy rooms_core_rooms_manage_delete on public.rooms
for delete to authenticated
using (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.rooms.manage'));

create policy stays_core_stays_read_select on public.stays
for select to authenticated
using (
  public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.stays.read')
  or public.platform_operational_read_allowed(public.legacy_hotel_property_id(hotel_id))
);
create policy stays_core_stays_manage_insert on public.stays
for insert to authenticated
with check (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.stays.manage'));
create policy stays_core_stays_manage_update on public.stays
for update to authenticated
using (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.stays.manage'))
with check (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.stays.manage'));
create policy stays_core_stays_manage_delete on public.stays
for delete to authenticated
using (public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.stays.manage'));

-- ---------------------------------------------------------------------------
-- Platform Admin impersonated write — the narrowest one that proves the
-- mechanism end to end (platform_impersonated_action_allowed is already
-- generic/reusable, added by 20261015200000; nothing about it is
-- Housekeeping-specific). Mirrors checkOutStayNow()
-- (modules/housekeeping/src/lib/stays-api.ts): status -> 'closed',
-- check_out_at -> now(). Re-derives the ACTING-AS person's own
-- core.stays.manage, never Admin Master's.
-- ---------------------------------------------------------------------------
create function public.platform_impersonated_checkout_stay(
  p_stay_id uuid, p_acting_as_membership_id uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_hotel_id uuid;
  v_status stay_status;
  v_property_id uuid;
  v_target_profile_id uuid;
begin
  select s.hotel_id, s.status into v_hotel_id, v_status from stays s where s.id = p_stay_id;
  if v_hotel_id is null then
    raise exception 'stay_not_found' using errcode = '22023';
  end if;

  v_property_id := legacy_hotel_property_id(v_hotel_id);
  if v_property_id is null then
    raise exception 'property_not_mapped' using errcode = '22023';
  end if;

  if not platform_impersonated_action_allowed(v_property_id, p_acting_as_membership_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select m.profile_id into v_target_profile_id
  from memberships m
  where m.id = p_acting_as_membership_id and m.property_id = v_property_id and m.status = 'active';
  if v_target_profile_id is null then
    raise exception 'invalid_acting_as_membership' using errcode = '22023';
  end if;

  if not profile_has_permission(v_target_profile_id, v_property_id, 'core.stays.manage') then
    raise exception 'acting_as_cannot_manage_stays' using errcode = '42501';
  end if;

  if v_status is distinct from 'active' then
    raise exception 'invalid_transition' using errcode = '22023';
  end if;

  update stays set status = 'closed', check_out_at = now()
  where id = p_stay_id and status = 'active';
  if not found then
    raise exception 'invalid_transition' using errcode = '22023';
  end if;

  perform log_platform_action(
    'platform.impersonated_stay_checked_out', 'stay', p_stay_id,
    jsonb_build_object(
      'property_id', v_property_id,
      'acting_as_membership_id', p_acting_as_membership_id,
      'acting_as_profile_id', v_target_profile_id
    )
  );
end;
$$;

revoke all on function public.platform_impersonated_checkout_stay(uuid, uuid) from public, anon;
grant execute on function public.platform_impersonated_checkout_stay(uuid, uuid) to authenticated;

commit;
