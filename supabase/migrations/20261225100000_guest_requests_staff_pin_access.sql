-- Lets a genuine, PIN-only staff_profiles operatore (no Core membership at
-- all -- the account type apps/staff's login screen issues) see and act on
-- guest_requests for their own hotel.
--
-- Confirmed live (real operatore session, Farouk / Palazzo Veneziano) while
-- building the Room Request queue in apps/staff: guest_requests' existing
-- select/update/delete policies all gate on current_staff_hotel(), which
-- requires has_property_access() -- an ACTIVE CORE MEMBERSHIP. A pure
-- operatore has none, so it saw zero rows no matter what was in the queue,
-- even logged in correctly with an active staff_profiles row.
--
-- This mirrors the pattern the newer, Core-native modules already use for
-- exactly this case (housekeeping_room_tasks/housekeeping_maintenance_
-- tickets' own housekeeping_staff_property_access(), from
-- housekeeping_ops_module/housekeeping_maintenance): resolve the caller's
-- hotel through has_module_access() alone, with no membership requirement.
-- Kept as guest_requests' own function rather than changing
-- current_staff_hotel() itself, which many other tables' policies also
-- depend on (reservations/stays/rooms/request_types/hotels/...), all well
-- outside this change's scope.
--
-- By design this grants the WHOLE hotel's queue, not a department-scoped
-- slice: request_categories.department exists but is unpopulated for every
-- category in the database today (verified), and the only other routing
-- signal (assigned_job_title_ids) is Core job-title-based and therefore
-- unreachable for a non-Core identity. A department filter can be added
-- later once there's a reliable, legacy-native signal to filter on.
create or replace function public.guest_requests_staff_pin_hotel()
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select current_staff_hotel_for_module('guest_requests');
$$;

alter policy guest_requests_select_hotel on guest_requests
using (
  (
    hotel_id = current_staff_hotel()
    and (
      current_staff_role() = any (array['admin'::staff_role, 'master'::staff_role])
      or current_staff_sees_full_queue()
      or current_staff_job_title_id() = any (assigned_job_title_ids)
    )
  )
  or hotel_id = guest_requests_staff_pin_hotel()
);

alter policy guest_requests_update_hotel on guest_requests
using (
  (
    hotel_id = current_staff_hotel()
    and (
      current_staff_role() = any (array['admin'::staff_role, 'master'::staff_role])
      or current_staff_sees_full_queue()
      or current_staff_job_title_id() = any (assigned_job_title_ids)
    )
  )
  or hotel_id = guest_requests_staff_pin_hotel()
)
with check (
  hotel_id = current_staff_hotel()
  or hotel_id = guest_requests_staff_pin_hotel()
);

alter policy guest_requests_delete_hotel on guest_requests
using (
  (
    hotel_id = current_staff_hotel()
    and (
      current_staff_role() = any (array['admin'::staff_role, 'master'::staff_role])
      or current_staff_sees_full_queue()
      or current_staff_job_title_id() = any (assigned_job_title_ids)
    )
  )
  or hotel_id = guest_requests_staff_pin_hotel()
);
