-- Reception R2 (Today workspace): arrivals/departures/in-house counts.
--
-- stays/reservations RLS (stays_select_front_desk/reservations_select_front_desk)
-- gates on current_staff_manages_front_desk() + current_staff_hotel(), which
-- is itself hardcoded to the legacy guest_requests staff_profiles bridge
-- (see current_staff_hotel()'s own body) -- a real, separately-tracked
-- unification gap (see the Reception design doc's audit), not something to
-- paper over here by widening another module's RLS. Reception's own
-- entitlement is the new Core has_permission('reception.view') model
-- instead, so this is a small dedicated aggregate, same shape as
-- legacy_hotel_for_property: it resolves the legacy hotel itself and
-- returns only three counts, never raw guest rows, gated on
-- has_permission(property_id, 'reception.view') rather than staff_profiles.

begin;

create function reception_today_summary(p_property_id uuid)
returns table (arrivals_today bigint, departures_today bigint, in_house bigint)
language sql stable security definer set search_path = public as $$
  select
    coalesce((
      select count(*) from reservations r
      where r.hotel_id = m.legacy_hotel_id and r.arrival_date = current_date and r.status = 'upcoming'
    ), 0),
    coalesce((
      select count(*) from stays s
      where s.hotel_id = m.legacy_hotel_id and s.status = 'active' and s.check_out_at::date = current_date
    ), 0),
    coalesce((
      select count(*) from stays s
      where s.hotel_id = m.legacy_hotel_id and s.status = 'active'
    ), 0)
  from legacy_property_mapping m
  where m.platform_property_id = p_property_id
    and has_property_access(p_property_id)
    and has_permission(p_property_id, 'reception.view');
$$;

revoke all on function reception_today_summary(uuid) from public;
grant execute on function reception_today_summary(uuid) to authenticated;

comment on function reception_today_summary(uuid) is
  'Reception''s "In sintesi" strip: arrivals/departures/in-house counts for today, bridged to the legacy hotel_id directly (not through staff_profiles) and gated on has_permission(property_id, ''reception.view''). Returns zero rows when not entitled/permitted or when no legacy mapping exists.';

commit;
