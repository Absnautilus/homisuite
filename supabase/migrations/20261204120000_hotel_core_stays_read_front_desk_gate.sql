-- Fase 1 step 1 (20261129130000) granted core.stays.read unconditionally to
-- the whole 'receptionist' role, which silently bypassed the original
-- front-desk privacy boundary from guest_requests (20260827120200):
-- "stays -- front desk (admin + reception operatore) manage; housekeeping
-- operatore never sees guest identity". A Team-bridged member whose Core
-- role is receptionist-tier but whose real department is housekeeping/
-- maintenance (tracked via staff_profiles/property_staff_details, not the
-- Core role) could read every stay at their hotel once step 1 shipped --
-- confirmed reproduced live via test 046's own fixture (the exact
-- Francesco-Breda-shaped scenario that migration already covers for
-- guest_requests), with zero current real-world impact only because no
-- active account happens to combine receptionist-tier Core access with a
-- non-reception department today (one, Michele Velox at Palazzo Veneziano,
-- was found and corrected to department='housekeeping' alongside this fix).
--
-- Only stays gets this treatment, not rooms: the original design never
-- gated room visibility by front-desk (rooms_select_same_hotel never
-- checked it), only stays (guest identity). A profile with no staff_profiles
-- row at all (pure Core-native membership, never bridged through the legacy
-- Housekeeping app) has no department concept to apply, so core.stays.read
-- alone still governs them unchanged -- this is what test 091's receptionist
-- fixture exercises and must keep passing.
begin;

drop policy stays_core_stays_read_select on public.stays;
create policy stays_core_stays_read_select on public.stays
for select to authenticated
using (
  (
    public.profile_has_permission((select auth.uid()), public.legacy_hotel_property_id(hotel_id), 'core.stays.read')
    and (
      not exists (
        select 1 from public.staff_profiles sp
        where sp.auth_user_id = (select auth.uid()) and sp.hotel_id = stays.hotel_id and sp.active
      )
      or public.current_staff_manages_front_desk()
    )
  )
  or public.platform_operational_read_allowed(public.legacy_hotel_property_id(hotel_id))
);

commit;
