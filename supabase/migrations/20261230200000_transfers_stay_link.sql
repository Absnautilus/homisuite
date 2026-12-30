-- Gives Transfer the same stay_id link Dining/Experiences/Specials already
-- have (restaurant_reservation_requests/experience_bookings/special_orders
-- all carry stay_id), closing the gap flagged in the Reception audit.
-- Nullable and manual by design: without a PMS the guest/room fields are
-- still free text (no automatic source of truth), so staff link a stay by
-- hand via the shared StayLinkField picker -- same posture as Smart Inbox's
-- own manual stay link, not an automated match.
alter table transfer_requests add column stay_id uuid;
alter table transfer_requests add constraint transfer_requests_hotel_stay_fkey foreign key (hotel_id, stay_id) references stays(hotel_id, id);

alter table transfers add column stay_id uuid;
alter table transfers add constraint transfers_hotel_stay_fkey foreign key (hotel_id, stay_id) references stays(hotel_id, id);

-- Best-effort backfill: a transfer's room_number is free text, stays key
-- their room by room_id, so the join goes through rooms. Only applied when
-- exactly one stay matches hotel+room+date -- an ambiguous match (two stays
-- in the same room overlapping that date, e.g. a same-day turnover) is left
-- null rather than guessed.
with candidates as (
  select tr.id as request_id, s.id as stay_id,
    count(*) over (partition by tr.id) as match_count
  from transfer_requests tr
  join rooms r on r.hotel_id = tr.hotel_id and r.room_number = tr.room_number
  join stays s on s.room_id = r.id and tr.transfer_date between s.check_in_at::date and s.check_out_at::date
  where tr.stay_id is null and tr.room_number is not null
)
update transfer_requests tr set stay_id = c.stay_id
from candidates c
where c.request_id = tr.id and c.match_count = 1;

with candidates as (
  select t.id as transfer_id, s.id as stay_id,
    count(*) over (partition by t.id) as match_count
  from transfers t
  join rooms r on r.hotel_id = t.hotel_id and r.room_number = t.room_number
  join stays s on s.room_id = r.id and t.transfer_date between s.check_in_at::date and s.check_out_at::date
  where t.stay_id is null and t.room_number is not null
)
update transfers t set stay_id = c.stay_id
from candidates c
where c.transfer_id = t.id and c.match_count = 1;

-- create_transfer_request_staff: optional p_stay_id, validated against the
-- same hotel (a plain existence+ownership check gives a clean error
-- instead of a raw FK violation). create_transfer_request (the anonymous
-- guest-facing prestay RPC) is untouched -- no stay exists yet at that
-- point, same posture as Dining's own prestay RPC.
create or replace function create_transfer_request_staff(
  p_hotel_id uuid, p_guest_first_name text, p_guest_last_name text, p_pax integer,
  p_transfer_date date, p_transfer_time time without time zone, p_direction text,
  p_route_from text, p_route_to text, p_guest_email text default null::text,
  p_guest_phone text default null::text, p_room_number text default null::text,
  p_booking_number text default null::text, p_bags_personal integer default 0,
  p_bags_cabin integer default 0, p_bags_standard integer default 0, p_bags_large integer default 0,
  p_route_id uuid default null::uuid, p_arrival_mode text default null::text,
  p_estimated_arrival_time time without time zone default null::time without time zone,
  p_flight_or_train_number text default null::text, p_flight_or_train_origin text default null::text,
  p_notes text default null::text, p_locale text default 'it'::text, p_stay_id uuid default null::uuid
)
returns transfer_requests
language plpgsql security definer set search_path to 'public'
as $$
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

-- accept_transfer_request: carry stay_id over from the request onto the
-- confirmed transfer, same as every other column it already copies.
create or replace function accept_transfer_request(p_request_id uuid)
returns transfers
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_request transfer_requests%rowtype;
  v_taxi_company_id uuid;
  v_transfer transfers%rowtype;
begin
  select * into v_request from transfer_requests where id = p_request_id;
  if v_request.id is null then
    raise exception 'request_not_found' using errcode = '22023';
  end if;

  if not has_permission(legacy_hotel_property_id(v_request.hotel_id), 'transfers.view') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update transfer_requests set
    status = 'accepted',
    reviewed_at = now(),
    reviewed_by = auth.uid()
  where id = p_request_id and status = 'pending';

  if not found then
    raise exception 'already_decided' using errcode = '22023';
  end if;

  if v_request.route_id is not null then
    select tr.default_taxi_company_id into v_taxi_company_id
    from transfer_routes tr
    where tr.id = v_request.route_id
      and tr.default_taxi_company_id is not null
      and exists (
        select 1 from service_partner_terms spt
        where spt.service_partner_id = tr.default_taxi_company_id
          and spt.hotel_id = v_request.hotel_id
          and spt.active
      );
  end if;

  insert into transfers (
    hotel_id, request_id, taxi_company_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale, created_by, stay_id
  ) values (
    v_request.hotel_id, v_request.id, v_taxi_company_id, v_request.guest_first_name, v_request.guest_last_name,
    v_request.guest_email, v_request.guest_phone, v_request.room_number, v_request.booking_number,
    v_request.pax, v_request.bags_personal, v_request.bags_cabin, v_request.bags_standard, v_request.bags_large,
    v_request.transfer_date, v_request.transfer_time, v_request.direction, v_request.route_id,
    v_request.route_from, v_request.route_to, v_request.quoted_price,
    v_request.arrival_mode, v_request.estimated_arrival_time, v_request.flight_or_train_number,
    v_request.flight_or_train_origin, v_request.notes, v_request.locale, auth.uid(), v_request.stay_id
  )
  returning * into v_transfer;

  return v_transfer;
end;
$$;
