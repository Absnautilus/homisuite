begin;

-- Step 8, from direct hotel feedback: the 6 feedback categories (step 6)
-- were already hardcoded in the guest app rather than hotel-configurable,
-- and the hotel had changed the category list twice before step 6 even
-- shipped. settings.feedbackCategories (a jsonb array of {key,label},
-- key slugified from label by the settings UI) replaces the hardcoded
-- list when the hotel sets one; resolve_reservation_link just reads it
-- straight through -- no migration needed on the settings side, same as
-- every other settings-jsonb key. A hotel that never touches this setting
-- keeps the existing default 6 categories, rendered client-side as before.

drop function resolve_reservation_link(text);
create function resolve_reservation_link(p_token text) returns table(
  reservation_id uuid, hotel_id uuid, guest_last_name text, confirmation_code text, arrival_date date,
  departure_date date, status reservation_status, room_number text, hotel_name text, hotel_guest_slug text,
  hotel_phone text, hotel_email text, hotel_website text, brand_color text, logo_path text, logo_updated_at text,
  show_room_pre_arrival boolean, loyalty_discount_code text,
  review_url_google text, review_url_booking text, review_url_tripadvisor text, feedback_categories jsonb,
  feedback_rating smallint, feedback_category_ratings jsonb, feedback_improve_suggestion text,
  feedback_next_stay_wish text, feedback_general_comment text
) language sql stable security definer set search_path = public, extensions as $$
  select r.id, h.id, r.guest_last_name, r.confirmation_code, r.arrival_date, r.departure_date, r.status,
    rm.room_number, h.name, h.guest_slug, p.settings ->> 'phone', p.settings ->> 'publicEmail', p.settings ->> 'website',
    p.settings ->> 'brandColor', case when p.id is not null then p.id::text || '/logo.png' else null end,
    p.settings ->> 'logoUpdatedAt', coalesce((p.settings ->> 'showRoomPreArrival')::boolean, true),
    p.settings ->> 'loyaltyDiscountCode',
    p.settings ->> 'reviewUrlGoogle', p.settings ->> 'reviewUrlBooking', p.settings ->> 'reviewUrlTripadvisor',
    p.settings -> 'feedbackCategories',
    fb.rating, fb.category_ratings, fb.improve_suggestion, fb.next_stay_wish, fb.general_comment
  from reservation_guest_links l join reservations r on r.id = l.reservation_id join hotels h on h.id = l.hotel_id
  left join rooms rm on rm.id = r.room_id left join legacy_property_mapping m on m.legacy_hotel_id = l.hotel_id
  left join properties p on p.id = m.platform_property_id left join reservation_feedback fb on fb.reservation_id = r.id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;
revoke all on function resolve_reservation_link(text) from public;
grant execute on function resolve_reservation_link(text) to anon;

commit;
