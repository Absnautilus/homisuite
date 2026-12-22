-- apps/staff's own "Partenza"/"In fermata" badge (room-detail-screen.tsx's
-- own deliberate v1 gap, flagged at the time: it needs a Core rooms/stays
-- bridge for staff sessions, analogous to housekeeping_staff_property_
-- access() for housekeeping_room_tasks/_maintenance_tickets/_attachments,
-- which staff_profiles accounts otherwise cannot reach at all (no Core
-- permissions, no memberships row).
--
-- A dedicated, narrow RPC rather than an RLS bridge straight onto rooms/
-- stays (the shape every other bridge in this file's siblings uses):
-- stays carries guest_last_name, guest_pin and other guest-facing identity
-- fields line staff have no reason to see for a cleaning/maintenance
-- round, unlike apps/web's own admin-side listTodayCheckouts() (a
-- Core-permissioned caller, legitimately allowed full stay detail). This
-- returns only room_number + the two timestamps the badge needs to derive
-- departure vs. staying -- same minimal-surface reasoning as
-- housekeeping_staff_roster() (id/name/department only, no auth details).
--
-- p_start/p_end bound the query to "today" in the caller's own local
-- timezone (device-computed, same local-day-bounds pattern apps/web's own
-- todayBoundsIso() already uses) rather than the server's -- a departure
-- at 23:50 local shouldn't vanish because the database's own clock reads
-- a different day.
create function housekeeping_staff_today_stays(p_property_id uuid, p_start timestamptz, p_end timestamptz)
returns table (room_number text, check_in_at timestamptz, check_out_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.room_number, s.check_in_at, s.check_out_at
  from stays s
  join rooms r on r.id = s.room_id
  join legacy_property_mapping m on m.legacy_hotel_id = s.hotel_id
  where m.platform_property_id = p_property_id
    and s.status = 'active'
    and s.check_in_at < p_end
    and s.check_out_at > p_start
    and housekeeping_staff_property_access(p_property_id)
  order by r.room_number;
$$;

revoke all on function housekeeping_staff_today_stays(uuid, timestamptz, timestamptz) from public;
grant execute on function housekeeping_staff_today_stays(uuid, timestamptz, timestamptz) to authenticated;
