-- Fase 0A hotfix: partner_respond_to_reservation had no guard against two
-- concurrent calls deciding the same reservation (last write wins, no
-- re-confirm/re-decline protection), and no capacity check at all against
-- service_partners.seats_indoor/seats_outdoor despite that data existing
-- since the previous migration -- a partner could over-book past their own
-- stated capacity with nothing in the booking flow noticing.
--
-- Two independent fixes, both inside the same function so one statement
-- can't run without the other:
--
-- 1. The UPDATE's own WHERE now re-checks confirmation_status is still
--    "undecided" (not confirmed/declined/cancelled). Postgres locks the
--    row it matches, so this is atomic on its own with no explicit lock:
--    two concurrent calls on the SAME request can't both succeed -- the
--    loser gets 0 rows back and `already_decided`, mirroring the
--    optimistic-concurrency guard just added to the staff-side
--    updateReservation() path in apps/web for the same reason.
--
-- 2. Confirming additionally sums party_size across every OTHER confirmed
--    reservation for the same partner + exact date/time (capacity is one
--    shared pool per service_partners row, not per hotel listing -- see
--    the previous migration's own comment), and raises capacity_exceeded
--    rather than confirm past it. This is a genuine check-then-act over
--    multiple rows, so it needs an explicit advisory lock keyed on
--    partner+date+time to serialize concurrent confirmations for the same
--    slot; skipped entirely when the partner has never set either seats
--    column (both null), so a partner who hasn't configured capacity sees
--    no change in behavior.
begin;

create or replace function partner_respond_to_reservation(
  p_request_id uuid,
  p_status text,
  p_note text default null
) returns restaurant_reservation_requests
language plpgsql security definer set search_path = public as $$
declare
  v_partner_id uuid;
  v_reservation_date date;
  v_reservation_time time;
  v_party_size int;
  v_seats_indoor smallint;
  v_seats_outdoor smallint;
  v_capacity int;
  v_confirmed_party int;
  v_request restaurant_reservation_requests%rowtype;
begin
  if p_status not in ('confirmed', 'declined') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  select r.partner_id, rr.reservation_date, rr.reservation_time, rr.party_size
    into v_partner_id, v_reservation_date, v_reservation_time, v_party_size
    from restaurant_reservation_requests rr
    join restaurants r on r.id = rr.restaurant_id
    where rr.id = p_request_id;

  if v_partner_id is null then
    raise exception 'reservation_not_found_or_not_linked' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_partner_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_status = 'confirmed' then
    select sp.seats_indoor, sp.seats_outdoor into v_seats_indoor, v_seats_outdoor
      from service_partners sp where sp.id = v_partner_id;

    if v_seats_indoor is not null or v_seats_outdoor is not null then
      -- Serializes only concurrent confirmations for this exact
      -- partner+date+time -- a different slot, or a decline, never waits
      -- on this lock.
      perform pg_advisory_xact_lock(hashtextextended(v_partner_id::text || v_reservation_date::text || v_reservation_time::text, 0));

      select coalesce(sum(rr.party_size), 0) into v_confirmed_party
        from restaurant_reservation_requests rr
        join restaurants r on r.id = rr.restaurant_id
        where r.partner_id = v_partner_id
          and rr.reservation_date = v_reservation_date
          and rr.reservation_time = v_reservation_time
          and rr.confirmation_status = 'confirmed'
          and rr.id <> p_request_id;

      v_capacity := coalesce(v_seats_indoor, 0) + coalesce(v_seats_outdoor, 0);
      if v_confirmed_party + v_party_size > v_capacity then
        raise exception 'capacity_exceeded' using errcode = '23514';
      end if;
    end if;
  end if;

  update restaurant_reservation_requests set
    confirmation_status = p_status,
    confirmation_note = p_note
  where id = p_request_id
    and confirmation_status not in ('confirmed', 'declined', 'cancelled')
  returning * into v_request;

  if not found then
    -- 22023 (invalid_parameter_value), not 40001 (serialization_failure):
    -- some connection poolers/clients treat 40001 as a signal to silently
    -- retry the whole statement, which on a genuinely already-decided row
    -- just retries forever and hangs the caller instead of surfacing the
    -- error -- confirmed empirically (a direct SQL call raised this
    -- instantly; the same call through PostgREST never returned).
    raise exception 'already_decided' using errcode = '22023';
  end if;

  return v_request;
end;
$$;

commit;
