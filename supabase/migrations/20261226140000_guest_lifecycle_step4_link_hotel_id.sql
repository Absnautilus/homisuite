-- resolve_reservation_link needs the hotel's own id, not just its name/slug
-- -- apps/guest calls setResolvedHotel(hotelId, ...) with it before
-- embedding the existing (anonymous) pre-arrival directory, which reads
-- getHotelId() internally. Also adds logo_updated_at, missing from the
-- first pass -- getHotelLogoUrl (guest-api.ts) needs both path and
-- updated_at non-null to build a URL at all, same as resolve_hotel_guest_slug
-- already returns. Missed on the first pass; return-shape change needs
-- drop+create, not or-replace.
begin;

drop function resolve_reservation_link(text);

create function resolve_reservation_link(p_token text) returns table(
  reservation_id uuid,
  hotel_id uuid,
  guest_last_name text,
  confirmation_code text,
  arrival_date date,
  departure_date date,
  status reservation_status,
  room_number text,
  hotel_name text,
  hotel_guest_slug text,
  hotel_phone text,
  hotel_email text,
  hotel_website text,
  brand_color text,
  logo_path text,
  logo_updated_at text
)
language sql stable security definer set search_path = public, extensions as $$
  select
    r.id, h.id, r.guest_last_name, r.confirmation_code, r.arrival_date, r.departure_date, r.status,
    rm.room_number, h.name, h.guest_slug,
    p.settings ->> 'phone', p.settings ->> 'publicEmail', p.settings ->> 'website',
    p.settings ->> 'brandColor',
    case when p.id is not null then p.id::text || '/logo.png' else null end,
    p.settings ->> 'logoUpdatedAt'
  from reservation_guest_links l
  join reservations r on r.id = l.reservation_id
  join hotels h on h.id = l.hotel_id
  left join rooms rm on rm.id = r.room_id
  left join legacy_property_mapping m on m.legacy_hotel_id = l.hotel_id
  left join properties p on p.id = m.platform_property_id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;
revoke all on function resolve_reservation_link(text) from public;
grant execute on function resolve_reservation_link(text) to anon;

commit;
