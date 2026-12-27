-- housekeeping-ops UX proposal, phase 4: "zona" field on rooms (the
-- persistent Core registry, not housekeeping_room_tasks' per-day rows --
-- a zone label is set once per room, not re-typed every day). Purely
-- informational per the proposal's own framing: no settings toggle, no
-- new organizational model enforced. A property that never sets a zone
-- sees no change at all (apps/staff keeps grouping by floor as today);
-- one that does gets its today's-rooms list grouped by zone instead.
alter table rooms add column if not exists zone text;

-- authenticated already holds the base GRANT on rooms (confirmed: used by
-- Core admin today) -- only a new RLS path is needed, scoped like the
-- staff app's other housekeeping-department reads (guest_requests), not
-- the misleadingly-named current_staff_hotel() (that one is hardcoded to
-- the guest_requests module via has_module_access(..., 'guest_requests'),
-- so a housekeeping-only property without that module enabled would
-- silently get zero rows through rooms_select_same_hotel).
create policy rooms_staff_housekeeping_select
  on rooms for select to authenticated
  using (hotel_id = current_staff_hotel_for_module('housekeeping'));
