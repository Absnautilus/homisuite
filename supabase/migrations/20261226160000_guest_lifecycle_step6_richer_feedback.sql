-- Guest lifecycle step 6, from further direct hotel feedback on step 5's
-- feedback card: it needed to be richer than one star rating + one free
-- text box.
--
-- Adds, per reservation (still one row, resubmitting still just replaces
-- it -- same idiom as everything else on this link):
--   - category_ratings jsonb: optional 1-5 star ratings per category
--     (Pulizia, Colazione, Reception/Concierge, Servizi, Struttura, Bar).
--     JSONB rather than one column per category -- the hotel has already
--     changed its mind about which categories it wants twice in one
--     session; a key set the guest UI defines, not the schema, means the
--     next change is a frontend edit, not another migration. Values are
--     still validated (1-5) server-side.
--   - improve_suggestion text (renamed from the old single `comment`
--     column -- same question, same meaning, now one of two rather than
--     the only one) and next_stay_wish text: both always asked, regardless
--     of the overall rating, unlike step 5's "below 5 only" comment box.
begin;

alter table reservation_feedback rename column comment to improve_suggestion;
alter table reservation_feedback add column next_stay_wish text;
alter table reservation_feedback add column category_ratings jsonb not null default '{}'::jsonb;

drop function submit_reservation_feedback(text, smallint, text);

create function submit_reservation_feedback(
  p_token text,
  p_rating smallint,
  p_category_ratings jsonb default '{}'::jsonb,
  p_improve_suggestion text default null,
  p_next_stay_wish text default null
) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_reservation reservations%rowtype;
  v_key text;
  v_value jsonb;
begin
  if p_rating < 1 or p_rating > 5 then
    raise exception 'invalid_rating';
  end if;

  for v_key, v_value in select * from jsonb_each(coalesce(p_category_ratings, '{}'::jsonb)) loop
    if jsonb_typeof(v_value) <> 'number' or (v_value)::text::numeric < 1 or (v_value)::text::numeric > 5 then
      raise exception 'invalid_category_rating';
    end if;
  end loop;

  select r.* into v_reservation
  from reservation_guest_links l
  join reservations r on r.id = l.reservation_id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');

  if v_reservation.id is null or v_reservation.status <> 'checked_out' then
    return false;
  end if;

  insert into reservation_feedback (hotel_id, reservation_id, rating, category_ratings, improve_suggestion, next_stay_wish)
  values (v_reservation.hotel_id, v_reservation.id, p_rating, coalesce(p_category_ratings, '{}'::jsonb), p_improve_suggestion, p_next_stay_wish)
  on conflict (reservation_id) do update set
    rating = excluded.rating,
    category_ratings = excluded.category_ratings,
    improve_suggestion = excluded.improve_suggestion,
    next_stay_wish = excluded.next_stay_wish,
    created_at = now();

  return true;
end;
$$;
revoke all on function submit_reservation_feedback(text, smallint, jsonb, text, text) from public, authenticated;
grant execute on function submit_reservation_feedback(text, smallint, jsonb, text, text) to anon;

-- resolve_reservation_link grows the new feedback fields so a revisit of
-- an already-answered link shows what was sent instead of asking again.
-- Return-shape change needs drop+create, same as every prior addition to
-- this function.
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
  feedback_rating smallint,
  feedback_category_ratings jsonb,
  feedback_improve_suggestion text,
  feedback_next_stay_wish text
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
    fb.rating,
    fb.category_ratings,
    fb.improve_suggestion,
    fb.next_stay_wish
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
