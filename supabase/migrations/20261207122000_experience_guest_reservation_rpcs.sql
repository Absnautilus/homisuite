-- Experiences' guest-facing RPC surface -- corrects this module's own
-- design assumption: 20261207120000's header claimed Dining has no guest
-- self-service booking. It does, via create_dining_reservation_request /
-- list_my_dining_reservations / cancel_dining_reservation (discovered
-- while surveying Dining's frontend to build Experiences' own). This
-- mirrors that exact three-function lifecycle for
-- experience_reservation_requests: same guest_stay_from_token() identity
-- (experiences has no guest auth of its own, same as dining), same
-- idempotent-create-on-duplicate-submit, same cancel-from-any-
-- not-yet-cancelled-state rule (an experience booked through a partner has
-- the same "plans changed after they said yes" case
-- cancel_dining_reservation's own comment calls out for dining).
--
-- No feedback RPCs mirrored (dining_reservation_feedback_rpcs is a later
-- iteration on top of Dining's own first version, same "mirrors Dining's
-- OWN first version" reasoning 20261207120000 already gave for omitting
-- guest_preference_tags/assigned_to/the richer status vocabulary).
begin;

create function create_experience_reservation_request(
  p_token text,
  p_experience_id uuid,
  p_reservation_date date,
  p_reservation_time time,
  p_party_size int,
  p_special_requests text default null
) returns experience_reservation_requests
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_stay stays%rowtype;
  v_room_number text;
  v_experience_hotel_id uuid;
  v_request experience_reservation_requests%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  -- Defense in depth: a guest with an otherwise-valid session at a hotel
  -- that never bought Experiences (or bought it and later disabled it)
  -- still can't write here, matching experiences_public_read's own gate.
  if not hotel_has_module(v_stay.hotel_id, 'experiences') then
    raise exception 'experiences_not_enabled' using errcode = '42501';
  end if;

  select e.hotel_id into v_experience_hotel_id
    from experiences e
    join experience_categories ec on ec.id = e.category_id
    where e.id = p_experience_id and e.hotel_id = v_stay.hotel_id and e.active and ec.active;

  if v_experience_hotel_id is null then
    raise exception 'experience_not_found' using errcode = '22023';
  end if;

  if p_reservation_date is null then
    raise exception 'invalid_reservation_date' using errcode = '22023';
  end if;

  if p_reservation_time is null then
    raise exception 'invalid_reservation_time' using errcode = '22023';
  end if;

  if p_party_size is null or p_party_size < 1 or p_party_size > 20 then
    raise exception 'invalid_party_size' using errcode = '22023';
  end if;

  if p_special_requests is not null and char_length(p_special_requests) > 500 then
    raise exception 'special_requests_too_long' using errcode = '22023';
  end if;

  if p_reservation_date < current_date then
    raise exception 'reservation_in_past' using errcode = '22023';
  end if;

  -- Same real, data-driven bound as create_dining_reservation_request: no
  -- reason for a guest to book an experience after their own checkout.
  if p_reservation_date > v_stay.check_out_at::date then
    raise exception 'reservation_after_checkout' using errcode = '22023';
  end if;

  update guest_requests_guest_sessions set last_seen_at = now()
    where token_hash = encode(digest(p_token, 'sha256'), 'hex');

  -- Idempotency: a double-tap or a retried request for the exact same
  -- experience/date/time returns the request already on file instead of
  -- creating a near-duplicate.
  select * into v_request
    from experience_reservation_requests
    where stay_id = v_stay.id
      and experience_id = p_experience_id
      and reservation_date = p_reservation_date
      and reservation_time = p_reservation_time
      and confirmation_status <> 'cancelled'
    order by created_at desc
    limit 1;
  if v_request.id is not null then
    return v_request;
  end if;

  select r.room_number into v_room_number from rooms r where r.id = v_stay.room_id;

  insert into experience_reservation_requests (
    hotel_id, experience_id, stay_id, room_number, guest_name, party_size,
    reservation_date, reservation_time, special_requests, source
  ) values (
    v_stay.hotel_id, p_experience_id, v_stay.id, v_room_number, v_stay.guest_last_name, p_party_size,
    p_reservation_date, p_reservation_time, p_special_requests, 'guest'
  )
  returning * into v_request;

  return v_request;
end;
$$;

revoke all on function create_experience_reservation_request(text, uuid, date, time, int, text) from public;
grant execute on function create_experience_reservation_request(text, uuid, date, time, int, text) to anon;

create function list_my_experience_reservations(p_token text) returns setof experience_reservation_requests
language plpgsql security definer stable set search_path = public as $$
declare
  v_stay stays%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  return query
    select r.*
    from experience_reservation_requests r
    where r.stay_id = v_stay.id
    order by r.reservation_date desc, r.reservation_time desc;
end;
$$;

revoke all on function list_my_experience_reservations(text) from public;
grant execute on function list_my_experience_reservations(text) to anon;

create function cancel_experience_reservation(
  p_token text,
  p_reservation_id uuid
) returns experience_reservation_requests
language plpgsql security definer set search_path = public as $$
declare
  v_stay stays%rowtype;
  v_request experience_reservation_requests%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  update experience_reservation_requests
    set confirmation_status = 'cancelled'
    where id = p_reservation_id
      and stay_id = v_stay.id
      and confirmation_status not in ('cancelled', 'declined')
      and reservation_date >= current_date
    returning * into v_request;

  if v_request.id is null then
    raise exception 'reservation_not_cancellable' using errcode = '22023';
  end if;

  return v_request;
end;
$$;

revoke all on function cancel_experience_reservation(text, uuid) from public;
grant execute on function cancel_experience_reservation(text, uuid) to anon;

commit;
