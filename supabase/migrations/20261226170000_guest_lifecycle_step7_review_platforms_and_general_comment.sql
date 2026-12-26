begin;

-- Step 7, from direct hotel feedback: no OTA/social platform (Google, Booking.com,
-- TripAdvisor, Facebook) lets a business post a review on a guest's behalf --
-- they all require the guest to submit it there themselves. The only real
-- "integration" is a direct link to the platform's own review page, which is
-- exactly what step 5's reviewUrl setting already was. This step just lets the
-- hotel configure one such link per platform (Google/Booking.com/TripAdvisor)
-- instead of a single generic one, shown as separate buttons at 5 stars.
-- reviewUrl itself is replaced by reviewUrlGoogle/reviewUrlBooking/
-- reviewUrlTripadvisor directly in properties.settings (no migration needed
-- there, same as every other settings-jsonb key) -- see resolve_reservation_link
-- below for the read side.

alter table reservation_feedback add column general_comment text;

drop function submit_reservation_feedback(text, smallint, jsonb, text, text);

create function submit_reservation_feedback(
  p_token text, p_rating smallint,
  p_category_ratings jsonb default '{}'::jsonb,
  p_improve_suggestion text default null,
  p_next_stay_wish text default null,
  p_general_comment text default null
) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_reservation reservations%rowtype;
  v_key text; v_value jsonb;
begin
  if p_rating < 1 or p_rating > 5 then raise exception 'invalid_rating'; end if;
  for v_key, v_value in select * from jsonb_each(coalesce(p_category_ratings, '{}'::jsonb)) loop
    if jsonb_typeof(v_value) <> 'number' or (v_value)::text::numeric < 1 or (v_value)::text::numeric > 5 then
      raise exception 'invalid_category_rating';
    end if;
  end loop;
  select r.* into v_reservation from reservation_guest_links l join reservations r on r.id = l.reservation_id
    where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');
  if v_reservation.id is null or v_reservation.status <> 'checked_out' then return false; end if;
  insert into reservation_feedback (hotel_id, reservation_id, rating, category_ratings, improve_suggestion, next_stay_wish, general_comment)
    values (v_reservation.hotel_id, v_reservation.id, p_rating, coalesce(p_category_ratings, '{}'::jsonb), p_improve_suggestion, p_next_stay_wish, p_general_comment)
    on conflict (reservation_id) do update set rating = excluded.rating, category_ratings = excluded.category_ratings,
      improve_suggestion = excluded.improve_suggestion, next_stay_wish = excluded.next_stay_wish,
      general_comment = excluded.general_comment, created_at = now();
  return true;
end; $$;
revoke all on function submit_reservation_feedback(text, smallint, jsonb, text, text, text) from public, authenticated;
grant execute on function submit_reservation_feedback(text, smallint, jsonb, text, text, text) to anon;

drop function resolve_reservation_link(text);
create function resolve_reservation_link(p_token text) returns table(
  reservation_id uuid, hotel_id uuid, guest_last_name text, confirmation_code text, arrival_date date,
  departure_date date, status reservation_status, room_number text, hotel_name text, hotel_guest_slug text,
  hotel_phone text, hotel_email text, hotel_website text, brand_color text, logo_path text, logo_updated_at text,
  show_room_pre_arrival boolean, loyalty_discount_code text,
  review_url_google text, review_url_booking text, review_url_tripadvisor text,
  feedback_rating smallint, feedback_category_ratings jsonb, feedback_improve_suggestion text,
  feedback_next_stay_wish text, feedback_general_comment text
) language sql stable security definer set search_path = public, extensions as $$
  select r.id, h.id, r.guest_last_name, r.confirmation_code, r.arrival_date, r.departure_date, r.status,
    rm.room_number, h.name, h.guest_slug, p.settings ->> 'phone', p.settings ->> 'publicEmail', p.settings ->> 'website',
    p.settings ->> 'brandColor', case when p.id is not null then p.id::text || '/logo.png' else null end,
    p.settings ->> 'logoUpdatedAt', coalesce((p.settings ->> 'showRoomPreArrival')::boolean, true),
    p.settings ->> 'loyaltyDiscountCode',
    p.settings ->> 'reviewUrlGoogle', p.settings ->> 'reviewUrlBooking', p.settings ->> 'reviewUrlTripadvisor',
    fb.rating, fb.category_ratings, fb.improve_suggestion, fb.next_stay_wish, fb.general_comment
  from reservation_guest_links l join reservations r on r.id = l.reservation_id join hotels h on h.id = l.hotel_id
  left join rooms rm on rm.id = r.room_id left join legacy_property_mapping m on m.legacy_hotel_id = l.hotel_id
  left join properties p on p.id = m.platform_property_id left join reservation_feedback fb on fb.reservation_id = r.id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;
revoke all on function resolve_reservation_link(text) from public;
grant execute on function resolve_reservation_link(text) to anon;

commit;
