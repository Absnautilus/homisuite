-- Guest lifecycle step 5: three refinements on the step 4 personal link,
-- from direct hotel feedback.
--
-- 1. Pre-arrival room visibility is now a per-hotel choice
--    (properties.settings.showRoomPreArrival, default on when unset --
--    step 4 already shipped showing it, so an existing link must keep
--    doing that, not silently stop).
-- 2. properties.settings.loyaltyDiscountCode, shown in the post-stay
--    "come back" card when set.
-- 3. A minimal feedback system with the escalation the hotel asked for:
--    5 stars -> properties.settings.reviewUrl (a single public review
--    link, left to the hotel which platform to pick); below 5 -> only an
--    internal free-text note, never pushed anywhere public. One row per
--    reservation (resubmitting updates it, same "one button, done" idiom
--    as the rest of this page) -- no dedicated review UI yet, read via
--    the same dual read policy as reservations/guests (core.reservations.
--    read, step 2) so it surfaces wherever a reservation is already shown.
begin;

create table reservation_feedback (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id) on delete cascade,
  reservation_id uuid not null unique references reservations(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

alter table reservation_feedback enable row level security;
revoke all on reservation_feedback from public, anon, authenticated;
grant select on reservation_feedback to authenticated;

create policy reservation_feedback_core_reservations_read_select on reservation_feedback
  for select
  using (
    profile_has_permission(auth.uid(), legacy_hotel_property_id(hotel_id), 'core.reservations.read')
    or platform_operational_read_allowed(legacy_hotel_property_id(hotel_id))
  );

-- Guest side: only once checked_out (status enforced here, not just left to
-- the UI) and only via the reservation's own link token -- no stay/session
-- needed, same reasoning as resolve_reservation_link itself.
create function submit_reservation_feedback(p_token text, p_rating smallint, p_comment text default null) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_reservation reservations%rowtype;
begin
  if p_rating < 1 or p_rating > 5 then
    raise exception 'invalid_rating';
  end if;

  select r.* into v_reservation
  from reservation_guest_links l
  join reservations r on r.id = l.reservation_id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');

  if v_reservation.id is null or v_reservation.status <> 'checked_out' then
    return false;
  end if;

  insert into reservation_feedback (hotel_id, reservation_id, rating, comment)
  values (v_reservation.hotel_id, v_reservation.id, p_rating, p_comment)
  on conflict (reservation_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now();

  return true;
end;
$$;
revoke all on function submit_reservation_feedback(text, smallint, text) from public, authenticated;
grant execute on function submit_reservation_feedback(text, smallint, text) to anon;

-- resolve_reservation_link grows the three new fields the guest page needs
-- (room visibility, loyalty code, review link) plus any feedback already on
-- file, so a returning visit to the same link shows "grazie" instead of
-- asking again. Return-shape change needs drop+create, not or-replace
-- (same as the step 4 follow-up that added hotel_id/logo_updated_at).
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
  logo_updated_at text,
  show_room_pre_arrival boolean,
  loyalty_discount_code text,
  review_url text,
  feedback_rating smallint
)
language sql stable security definer set search_path = public, extensions as $$
  select
    r.id, h.id, r.guest_last_name, r.confirmation_code, r.arrival_date, r.departure_date, r.status,
    rm.room_number, h.name, h.guest_slug,
    p.settings ->> 'phone', p.settings ->> 'publicEmail', p.settings ->> 'website',
    p.settings ->> 'brandColor',
    case when p.id is not null then p.id::text || '/logo.png' else null end,
    p.settings ->> 'logoUpdatedAt',
    coalesce((p.settings ->> 'showRoomPreArrival')::boolean, true),
    p.settings ->> 'loyaltyDiscountCode',
    p.settings ->> 'reviewUrl',
    fb.rating
  from reservation_guest_links l
  join reservations r on r.id = l.reservation_id
  join hotels h on h.id = l.hotel_id
  left join rooms rm on rm.id = r.room_id
  left join legacy_property_mapping m on m.legacy_hotel_id = l.hotel_id
  left join properties p on p.id = m.platform_property_id
  left join reservation_feedback fb on fb.reservation_id = r.id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;
revoke all on function resolve_reservation_link(text) from public;
grant execute on function resolve_reservation_link(text) to anon;

commit;
