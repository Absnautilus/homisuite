-- Transfer routes: "bagagli inclusi gratis" becomes a per-person,
-- per-bag-type allowance instead of one flat total across the lot.
-- Explicit reversal of 20261208120000's own design note ("one surcharge
-- dimension, not a per-bag-type matrix") -- direct follow-up feedback once
-- the settings UI was live: a hotel's real franchigia genuinely differs by
-- bag type (e.g. 1 free personal item + 1 free cabin bag per person, 0
-- free hold/oversized bags), and it scales with party size, not a flat
-- count for the whole booking. The per-extra-bag surcharge itself stays a
-- single flat rate (extra_bag_price, unchanged) -- only the free allowance
-- gets granular.
begin;

alter table transfer_routes
  add column included_bags_personal int not null default 0 check (included_bags_personal >= 0),
  add column included_bags_cabin int not null default 0 check (included_bags_cabin >= 0),
  add column included_bags_standard int not null default 0 check (included_bags_standard >= 0),
  add column included_bags_large int not null default 0 check (included_bags_large >= 0);

-- Best-effort carry-over for any route already configured under the old
-- flat column: "bagaglio personale" is the type a flat franchigia most
-- commonly meant in practice, so the old total lands there rather than
-- silently vanishing. Hotels are expected to revisit each route's own
-- settings now that the four types can be set independently.
update transfer_routes set included_bags_personal = included_bags where included_bags > 0;

alter table transfer_routes drop column included_bags;

-- compute_transfer_quote: now takes the four bag counts directly instead
-- of their bare sum, so each type's own per-person allowance applies to
-- its own count -- unused "personal item" allowance never covers an extra
-- hold bag, matching the hotel's actual franchigia per type.
drop function compute_transfer_quote(uuid, int, int, time);

create function compute_transfer_quote(
  p_route_id uuid, p_pax int,
  p_bags_personal int, p_bags_cabin int, p_bags_standard int, p_bags_large int,
  p_transfer_time time
) returns numeric
language plpgsql stable as $$
declare
  v_tiers jsonb;
  v_included_personal int;
  v_included_cabin int;
  v_included_standard int;
  v_included_large int;
  v_extra_bag_price numeric;
  v_base numeric;
  v_extra_bags int;
begin
  if p_route_id is null then
    return null;
  end if;

  select price_tiers, included_bags_personal, included_bags_cabin, included_bags_standard, included_bags_large, extra_bag_price
    into v_tiers, v_included_personal, v_included_cabin, v_included_standard, v_included_large, v_extra_bag_price
    from transfer_routes where id = p_route_id;

  v_base := compute_transfer_price(v_tiers, p_pax, is_transfer_night_time(p_transfer_time));
  if v_base is null then
    return null;
  end if;

  v_extra_bags :=
    greatest(0, coalesce(p_bags_personal, 0) - v_included_personal * p_pax) +
    greatest(0, coalesce(p_bags_cabin, 0) - v_included_cabin * p_pax) +
    greatest(0, coalesce(p_bags_standard, 0) - v_included_standard * p_pax) +
    greatest(0, coalesce(p_bags_large, 0) - v_included_large * p_pax);

  return v_base + v_extra_bags * coalesce(v_extra_bag_price, 0);
end;
$$;

-- create_transfer_request / create_transfer_request_staff: identical
-- signature to before (so CREATE OR REPLACE keeps each function's own
-- OID/grants/identity) -- only the compute_transfer_quote call changes, to
-- pass the four bag counts instead of their sum.
create or replace function create_transfer_request(
  p_hotel_slug text,
  p_guest_first_name text,
  p_guest_last_name text,
  p_guest_email text,
  p_guest_phone text,
  p_pax int,
  p_transfer_date date,
  p_transfer_time time,
  p_direction text,
  p_route_from text,
  p_route_to text,
  p_room_number text default null,
  p_booking_number text default null,
  p_bags_personal int default 0,
  p_bags_cabin int default 0,
  p_bags_standard int default 0,
  p_bags_large int default 0,
  p_route_id uuid default null,
  p_arrival_mode text default null,
  p_estimated_arrival_time time default null,
  p_flight_or_train_number text default null,
  p_flight_or_train_origin text default null,
  p_notes text default null,
  p_locale text default 'en'
) returns transfer_requests
language plpgsql security definer set search_path = public as $$
declare
  v_hotel_id uuid;
  v_route_hotel_id uuid;
  v_quoted_price numeric;
  v_request transfer_requests%rowtype;
begin
  select id into v_hotel_id from hotels where guest_slug = p_hotel_slug and active;
  if v_hotel_id is null then
    raise exception 'hotel_not_found' using errcode = '22023';
  end if;

  if not hotel_has_module(v_hotel_id, 'transfers') then
    raise exception 'transfers_not_enabled' using errcode = '42501';
  end if;

  if p_direction not in ('arrival', 'departure') then
    raise exception 'invalid_direction' using errcode = '22023';
  end if;
  if p_pax is null or p_pax < 1 then
    raise exception 'invalid_pax' using errcode = '22023';
  end if;
  if p_transfer_date is null or p_transfer_date < current_date then
    raise exception 'invalid_transfer_date' using errcode = '22023';
  end if;
  if p_transfer_time is null then
    raise exception 'invalid_transfer_time' using errcode = '22023';
  end if;
  if coalesce(trim(p_guest_first_name), '') = '' or coalesce(trim(p_guest_last_name), '') = '' then
    raise exception 'guest_name_required' using errcode = '22023';
  end if;
  if coalesce(trim(p_guest_email), '') = '' or coalesce(trim(p_guest_phone), '') = '' then
    raise exception 'guest_contact_required' using errcode = '22023';
  end if;
  if coalesce(trim(p_route_from), '') = '' or coalesce(trim(p_route_to), '') = '' then
    raise exception 'route_required' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'notes_too_long' using errcode = '22023';
  end if;

  if p_route_id is not null then
    select hotel_id into v_route_hotel_id from transfer_routes where id = p_route_id and active;
    if v_route_hotel_id is null or v_route_hotel_id <> v_hotel_id then
      raise exception 'route_not_found' using errcode = '22023';
    end if;
    v_quoted_price := compute_transfer_quote(p_route_id, p_pax, p_bags_personal, p_bags_cabin, p_bags_standard, p_bags_large, p_transfer_time);
  end if;

  insert into transfer_requests (
    hotel_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, quoted_price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale, source
  ) values (
    v_hotel_id, p_guest_first_name, p_guest_last_name, p_guest_email, p_guest_phone,
    p_room_number, p_booking_number, p_pax, p_bags_personal, p_bags_cabin, p_bags_standard, p_bags_large,
    p_transfer_date, p_transfer_time, p_direction, p_route_id, p_route_from, p_route_to, v_quoted_price,
    p_arrival_mode, p_estimated_arrival_time, p_flight_or_train_number, p_flight_or_train_origin,
    p_notes, p_locale, 'guest'
  )
  returning * into v_request;

  return v_request;
end;
$$;

create or replace function create_transfer_request_staff(
  p_hotel_id uuid,
  p_guest_first_name text,
  p_guest_last_name text,
  p_pax int,
  p_transfer_date date,
  p_transfer_time time,
  p_direction text,
  p_route_from text,
  p_route_to text,
  p_guest_email text default null,
  p_guest_phone text default null,
  p_room_number text default null,
  p_booking_number text default null,
  p_bags_personal int default 0,
  p_bags_cabin int default 0,
  p_bags_standard int default 0,
  p_bags_large int default 0,
  p_route_id uuid default null,
  p_arrival_mode text default null,
  p_estimated_arrival_time time default null,
  p_flight_or_train_number text default null,
  p_flight_or_train_origin text default null,
  p_notes text default null,
  p_locale text default 'it',
  p_stay_id uuid default null
) returns transfer_requests
language plpgsql security definer set search_path = public as $$
declare
  v_route_hotel_id uuid;
  v_quoted_price numeric;
  v_request transfer_requests%rowtype;
begin
  if not has_permission(legacy_hotel_property_id(p_hotel_id), 'transfers.view') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_direction not in ('arrival', 'departure') then
    raise exception 'invalid_direction' using errcode = '22023';
  end if;
  if p_pax is null or p_pax < 1 then
    raise exception 'invalid_pax' using errcode = '22023';
  end if;
  if p_transfer_date is null then
    raise exception 'invalid_transfer_date' using errcode = '22023';
  end if;
  if p_transfer_time is null then
    raise exception 'invalid_transfer_time' using errcode = '22023';
  end if;
  if coalesce(trim(p_guest_first_name), '') = '' or coalesce(trim(p_guest_last_name), '') = '' then
    raise exception 'guest_name_required' using errcode = '22023';
  end if;
  if coalesce(trim(p_route_from), '') = '' or coalesce(trim(p_route_to), '') = '' then
    raise exception 'route_required' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'notes_too_long' using errcode = '22023';
  end if;

  if p_route_id is not null then
    select hotel_id into v_route_hotel_id from transfer_routes where id = p_route_id and active;
    if v_route_hotel_id is null or v_route_hotel_id <> p_hotel_id then
      raise exception 'route_not_found' using errcode = '22023';
    end if;
    v_quoted_price := compute_transfer_quote(p_route_id, p_pax, p_bags_personal, p_bags_cabin, p_bags_standard, p_bags_large, p_transfer_time);
  end if;

  if p_stay_id is not null and not exists (select 1 from stays where id = p_stay_id and hotel_id = p_hotel_id) then
    raise exception 'stay_not_found' using errcode = '22023';
  end if;

  insert into transfer_requests (
    hotel_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, quoted_price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale, source, created_by, stay_id
  ) values (
    p_hotel_id, p_guest_first_name, p_guest_last_name, p_guest_email, p_guest_phone,
    p_room_number, p_booking_number, p_pax, p_bags_personal, p_bags_cabin, p_bags_standard, p_bags_large,
    p_transfer_date, p_transfer_time, p_direction, p_route_id, p_route_from, p_route_to, v_quoted_price,
    p_arrival_mode, p_estimated_arrival_time, p_flight_or_train_number, p_flight_or_train_origin,
    p_notes, p_locale, 'staff', auth.uid(), p_stay_id
  )
  returning * into v_request;

  return v_request;
end;
$$;

commit;
