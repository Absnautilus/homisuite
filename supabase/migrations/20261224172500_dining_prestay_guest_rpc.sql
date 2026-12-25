-- Dining's own prestay intake RPC -- the same anonymous, stay-free shape
-- as create_transfer_request (transfers_module_step1): resolves the hotel
-- from p_hotel_slug instead of a stay token, requires guest_name/email/
-- phone (no stay to fall back on for contact), and takes room_number/
-- booking_reference as optional extras rather than an identity source.
-- Writes with source = 'guest' and stay_id left null, which the column
-- already allowed -- the 'staff' source already writes stay-free rows the
-- same way for phone-booked reservations.
--
-- get_dining_reservation_tracking is the public, anonymous counterpart to
-- the booking RPC: the guest's one way back to this request without a
-- login, mirroring get_transfer_tracking's own privacy posture (no
-- guest_email/guest_phone in the read).
begin;

create function create_dining_reservation_request_prestay(
  p_hotel_slug text,
  p_restaurant_id uuid,
  p_guest_name text,
  p_guest_email text,
  p_guest_phone text,
  p_reservation_date date,
  p_reservation_time time,
  p_party_size int,
  p_special_requests text default null,
  p_room_number text default null,
  p_booking_reference text default null
) returns restaurant_reservation_requests
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hotel_id uuid;
  v_request restaurant_reservation_requests%rowtype;
begin
  select id into v_hotel_id from hotels where guest_slug = p_hotel_slug and active;
  if v_hotel_id is null then
    raise exception 'hotel_not_found' using errcode = '22023';
  end if;

  if not hotel_has_module(v_hotel_id, 'dining') then
    raise exception 'dining_not_enabled' using errcode = '42501';
  end if;

  if not exists (
    select 1 from restaurants where id = p_restaurant_id and hotel_id = v_hotel_id and active
  ) then
    raise exception 'restaurant_not_found' using errcode = '22023';
  end if;

  if coalesce(trim(p_guest_name), '') = '' then
    raise exception 'guest_name_required' using errcode = '22023';
  end if;
  if coalesce(trim(p_guest_email), '') = '' or coalesce(trim(p_guest_phone), '') = '' then
    raise exception 'guest_contact_required' using errcode = '22023';
  end if;

  if p_reservation_date is null or p_reservation_date < current_date then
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

  insert into restaurant_reservation_requests (
    hotel_id, restaurant_id, room_number, booking_reference, guest_name, guest_email, guest_phone,
    party_size, reservation_date, reservation_time, special_requests, source
  ) values (
    v_hotel_id, p_restaurant_id, p_room_number, p_booking_reference, trim(p_guest_name), trim(p_guest_email), trim(p_guest_phone),
    p_party_size, p_reservation_date, p_reservation_time, p_special_requests, 'guest'
  )
  returning * into v_request;

  return v_request;
end;
$$;

revoke all on function create_dining_reservation_request_prestay(text, uuid, text, text, text, date, time, int, text, text, text) from public;
grant execute on function create_dining_reservation_request_prestay(text, uuid, text, text, text, date, time, int, text, text, text) to anon;

create function get_dining_reservation_tracking(p_reservation_id uuid) returns table(
  confirmation_status text,
  guest_name text,
  party_size int,
  reservation_date date,
  reservation_time time,
  restaurant_name text,
  hotel_name text
)
language sql stable security definer set search_path = public as $$
  select
    r.confirmation_status, r.guest_name, r.party_size, r.reservation_date, r.reservation_time,
    coalesce(r.custom_restaurant_name, rest.name), h.name
  from restaurant_reservation_requests r
  join hotels h on h.id = r.hotel_id
  left join restaurants rest on rest.id = r.restaurant_id
  where r.id = p_reservation_id;
$$;

revoke all on function get_dining_reservation_tracking(uuid) from public;
grant execute on function get_dining_reservation_tracking(uuid) to anon, authenticated;

commit;
