-- Fase 5 (Homisuite Roadmap), "Transfer" -- follow-up to step 4, from real
-- pricing-sheet feedback after seeing the admin UI live:
--
-- 1) Baggage: a flat franchigia (N bags included free) + a fixed price for
--    every bag beyond it, per transfer_routes row (their own example: a
--    route's quote already varies by pax/day-night band -- bags are the
--    same shape, one more surcharge dimension, not a per-bag-type matrix).
--
-- 2) Commission: service_partner_terms (the hotel/taxi-company-wide
--    accordo commerciale from step 4's own Settings tab) stays the
--    default, but a route can now override it (their own example: car
--    airport-hotel at a flat euro amount, water taxi airport-hotel at a
--    different flat amount -- same two points, different mode, different
--    commission). Nullable columns on transfer_routes: null means "use
--    the hotel-wide default", same escape-hatch shape already used
--    throughout this schema (e.g. transfer_requests.route_id itself).
--
-- 3) Staff-entered requests: today create_transfer_request is anon-only
--    (guest intake via the public link) -- staff taking a phone/in-person
--    booking had no path in. Adds source/created_by (same two columns
--    every other module's own reservation/order table already carries)
--    and a staff-facing RPC that mirrors the guest one but checks
--    transfers.view instead of a public hotel_slug lookup. Left in the
--    same 'pending' queue a guest request lands in, not auto-accepted --
--    matches Experiences' own createReservation, which also leaves a
--    staff-entered booking pending its own confirm step.
begin;

alter table transfer_routes
  add column included_bags int not null default 0 check (included_bags >= 0),
  add column extra_bag_price numeric check (extra_bag_price is null or extra_bag_price >= 0),
  add column commission_type text check (commission_type is null or commission_type in ('percentage', 'fixed_amount')),
  add column commission_basis text check (commission_basis is null or commission_basis in ('per_guest', 'total')),
  add column commission_rate numeric check (commission_rate is null or commission_rate >= 0);

alter table transfer_requests
  add column source text not null default 'guest' check (source in ('staff', 'guest')),
  add column created_by uuid references profiles(id),
  alter column guest_email drop not null,
  alter column guest_phone drop not null;

-- Shared by both create_transfer_request (guest) and
-- create_transfer_request_staff below -- the day/night pax-band lookup
-- plus the new bag surcharge, in one place so neither RPC can drift from
-- the other on how a quote is actually computed.
create function compute_transfer_quote(p_route_id uuid, p_pax int, p_total_bags int, p_transfer_time time) returns numeric
language plpgsql stable as $$
declare
  v_tiers jsonb;
  v_included_bags int;
  v_extra_bag_price numeric;
  v_base numeric;
begin
  if p_route_id is null then
    return null;
  end if;

  select price_tiers, included_bags, extra_bag_price
    into v_tiers, v_included_bags, v_extra_bag_price
    from transfer_routes where id = p_route_id;

  v_base := compute_transfer_price(v_tiers, p_pax, is_transfer_night_time(p_transfer_time));
  if v_base is null then
    return null;
  end if;

  return v_base + greatest(0, coalesce(p_total_bags, 0) - v_included_bags) * coalesce(v_extra_bag_price, 0);
end;
$$;

-- create_transfer_request: now folds in the bag surcharge via
-- compute_transfer_quote instead of the bare day/night lookup.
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
  p_locale text default 'it'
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
    v_quoted_price := compute_transfer_quote(p_route_id, p_pax, p_bags_personal + p_bags_cabin + p_bags_standard + p_bags_large, p_transfer_time);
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

-- create_transfer_request_staff: same validation/quote logic, but p_hotel_id
-- directly (the caller already has it resolved, same as every other
-- module's own staff-create path) and transfers.view instead of a public
-- hotel_slug lookup. source/created_by are the only two things that
-- differ in the inserted row.
create function create_transfer_request_staff(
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
  p_locale text default 'it'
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
    v_quoted_price := compute_transfer_quote(p_route_id, p_pax, p_bags_personal + p_bags_cabin + p_bags_standard + p_bags_large, p_transfer_time);
  end if;

  insert into transfer_requests (
    hotel_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, quoted_price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale, source, created_by
  ) values (
    p_hotel_id, p_guest_first_name, p_guest_last_name, p_guest_email, p_guest_phone,
    p_room_number, p_booking_number, p_pax, p_bags_personal, p_bags_cabin, p_bags_standard, p_bags_large,
    p_transfer_date, p_transfer_time, p_direction, p_route_id, p_route_from, p_route_to, v_quoted_price,
    p_arrival_mode, p_estimated_arrival_time, p_flight_or_train_number, p_flight_or_train_origin,
    p_notes, p_locale, 'staff', auth.uid()
  )
  returning * into v_request;

  return v_request;
end;
$$;

revoke all on function create_transfer_request_staff(
  uuid, text, text, int, date, time, text, text, text,
  text, text, text, text, int, int, int, int, uuid, text, time, text, text, text, text
) from public;
grant execute on function create_transfer_request_staff(
  uuid, text, text, int, date, time, text, text, text,
  text, text, text, text, int, int, int, int, uuid, text, time, text, text, text, text
) to authenticated;

commit;
