-- Experiences' own prestay intake RPC -- same shape as Dining's sibling
-- migration (dining_prestay_guest_rpc), checking experiences/
-- experience_categories instead of restaurants.
begin;

create function create_experience_reservation_request_prestay(
  p_hotel_slug text,
  p_experience_id uuid,
  p_guest_name text,
  p_guest_email text,
  p_guest_phone text,
  p_reservation_date date,
  p_reservation_time time,
  p_party_size int,
  p_special_requests text default null,
  p_room_number text default null,
  p_booking_reference text default null
) returns experience_reservation_requests
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hotel_id uuid;
  v_experience_hotel_id uuid;
  v_request experience_reservation_requests%rowtype;
begin
  select id into v_hotel_id from hotels where guest_slug = p_hotel_slug and active;
  if v_hotel_id is null then
    raise exception 'hotel_not_found' using errcode = '22023';
  end if;

  if not hotel_has_module(v_hotel_id, 'experiences') then
    raise exception 'experiences_not_enabled' using errcode = '42501';
  end if;

  select e.hotel_id into v_experience_hotel_id
    from experiences e
    join experience_categories ec on ec.id = e.category_id
    where e.id = p_experience_id and e.hotel_id = v_hotel_id and e.active and ec.active;

  if v_experience_hotel_id is null then
    raise exception 'experience_not_found' using errcode = '22023';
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

  insert into experience_reservation_requests (
    hotel_id, experience_id, room_number, booking_reference, guest_name, guest_email, guest_phone,
    party_size, reservation_date, reservation_time, special_requests, source
  ) values (
    v_hotel_id, p_experience_id, p_room_number, p_booking_reference, trim(p_guest_name), trim(p_guest_email), trim(p_guest_phone),
    p_party_size, p_reservation_date, p_reservation_time, p_special_requests, 'guest'
  )
  returning * into v_request;

  return v_request;
end;
$$;

revoke all on function create_experience_reservation_request_prestay(text, uuid, text, text, text, date, time, int, text, text, text) from public;
grant execute on function create_experience_reservation_request_prestay(text, uuid, text, text, text, date, time, int, text, text, text) to anon;

create function get_experience_reservation_tracking(p_reservation_id uuid) returns table(
  confirmation_status text,
  guest_name text,
  party_size int,
  reservation_date date,
  reservation_time time,
  experience_name text,
  hotel_name text
)
language sql stable security definer set search_path = public as $$
  select
    r.confirmation_status, r.guest_name, r.party_size, r.reservation_date, r.reservation_time,
    e.name, h.name
  from experience_reservation_requests r
  join hotels h on h.id = r.hotel_id
  left join experiences e on e.id = r.experience_id
  where r.id = p_reservation_id;
$$;

revoke all on function get_experience_reservation_tracking(uuid) from public;
grant execute on function get_experience_reservation_tracking(uuid) to anon, authenticated;

commit;
