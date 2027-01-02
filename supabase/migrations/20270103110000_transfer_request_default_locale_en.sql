-- create_transfer_request's own p_locale default was 'it'. The client
-- (apps/guest) now always passes the guest's real locale explicitly (see
-- guest-api.ts/pre-arrival-screen.tsx), so this default only matters for a
-- caller that omits it -- but when it does apply, defaulting to Italian for
-- every guest this product doesn't yet know the language of was never
-- right. English is the safer default (matches the confirmation email's
-- own unknown-locale fallback, send-transfer-request-email/index.ts).
-- CREATE OR REPLACE is safe here: only a parameter default changes, not the
-- function's return type.
begin;

create or replace function public.create_transfer_request(
  p_hotel_slug text, p_guest_first_name text, p_guest_last_name text, p_guest_email text, p_guest_phone text,
  p_pax integer, p_transfer_date date, p_transfer_time time without time zone, p_direction text,
  p_route_from text, p_route_to text, p_room_number text default null::text, p_booking_number text default null::text,
  p_bags_personal integer default 0, p_bags_cabin integer default 0, p_bags_standard integer default 0, p_bags_large integer default 0,
  p_route_id uuid default null::uuid, p_arrival_mode text default null::text,
  p_estimated_arrival_time time without time zone default null::time without time zone,
  p_flight_or_train_number text default null::text, p_flight_or_train_origin text default null::text,
  p_notes text default null::text, p_locale text default 'en'::text
) returns transfer_requests
language plpgsql security definer set search_path to 'public' as $function$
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
$function$;

commit;
