-- 20261207121000_backfill_cancel_dining_reservation +
-- 20261207122000_experience_guest_reservation_rpcs (Fase 4 -- Experiences
-- & Specials): Experiences' guest-facing booking lifecycle
-- (create/list/cancel), mirroring Dining's own guest RPCs exactly --
-- including backfilling cancel_dining_reservation itself, which existed
-- live with no migration file anywhere in this repo (the same class of
-- drift as sync-pms-stays/create-staff-account) and, unlike the module's
-- other guest RPCs, was also granted to `authenticated` -- tightened here
-- to anon-only.
begin;
create extension if not exists pgtap;
select plan(29);

insert into hotels (id, name, timezone, active) values
  ('00000100-0000-0000-0000-00000000ff01', 'Hotel Experiences Guest Test', 'Europe/Rome', true),
  ('00000100-0000-0000-0000-00000000ff02', 'Hotel Senza Experiences', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000100-0000-0000-0000-00000000ff01' and mo.slug in ('experiences', 'dining');

insert into rooms (id, hotel_id, room_number) values
  ('00000100-0000-0000-0000-0000000a0b01', '00000100-0000-0000-0000-00000000ff01', '301'),
  ('00000100-0000-0000-0000-0000000a0b02', '00000100-0000-0000-0000-00000000ff02', '102'),
  ('00000100-0000-0000-0000-0000000a0b03', '00000100-0000-0000-0000-00000000ff01', '302');

insert into stays (id, hotel_id, room_id, guest_last_name, check_in_at, check_out_at, status) values
  ('00000100-0000-0000-0000-0000000a0c01', '00000100-0000-0000-0000-00000000ff01', '00000100-0000-0000-0000-0000000a0b01', 'Guestoni', now() - interval '1 day', now() + interval '2 days', 'active'),
  ('00000100-0000-0000-0000-0000000a0c02', '00000100-0000-0000-0000-00000000ff02', '00000100-0000-0000-0000-0000000a0b02', 'NoExp', now() - interval '1 day', now() + interval '2 days', 'active'),
  ('00000100-0000-0000-0000-0000000a0c03', '00000100-0000-0000-0000-00000000ff01', '00000100-0000-0000-0000-0000000a0b01', 'CheckedOut', now() - interval '5 days', now() - interval '1 day', 'active'),
  ('00000100-0000-0000-0000-0000000a0c04', '00000100-0000-0000-0000-00000000ff01', '00000100-0000-0000-0000-0000000a0b03', 'OtherGuest', now() - interval '1 day', now() + interval '2 days', 'active');

insert into guest_requests_guest_sessions (stay_id, token_hash, expires_at) values
  ('00000100-0000-0000-0000-0000000a0c01', encode(digest('exp100-token-valid', 'sha256'), 'hex'), now() + interval '1 day'),
  ('00000100-0000-0000-0000-0000000a0c02', encode(digest('exp100-token-no-module', 'sha256'), 'hex'), now() + interval '1 day'),
  ('00000100-0000-0000-0000-0000000a0c03', encode(digest('exp100-token-checked-out', 'sha256'), 'hex'), now() + interval '1 day'),
  ('00000100-0000-0000-0000-0000000a0c01', encode(digest('exp100-token-expired', 'sha256'), 'hex'), now() - interval '1 hour'),
  ('00000100-0000-0000-0000-0000000a0c04', encode(digest('exp100-token-other-guest', 'sha256'), 'hex'), now() + interval '1 day');

insert into experience_categories (id, hotel_id, name) values
  ('00000100-0000-0000-0000-00000000cc01', '00000100-0000-0000-0000-00000000ff01', 'Tours'),
  ('00000100-0000-0000-0000-00000000cc02', '00000100-0000-0000-0000-00000000ff02', 'Altro');
insert into experiences (id, hotel_id, category_id, name, active) values
  ('00000100-0000-0000-0000-0000000ea001', '00000100-0000-0000-0000-00000000ff01', '00000100-0000-0000-0000-00000000cc01', 'City Walk', true),
  ('00000100-0000-0000-0000-0000000ea002', '00000100-0000-0000-0000-00000000ff01', '00000100-0000-0000-0000-00000000cc01', 'Discontinued Tour', false),
  ('00000100-0000-0000-0000-0000000ea099', '00000100-0000-0000-0000-00000000ff02', '00000100-0000-0000-0000-00000000cc02', 'Altrove Tour', true);

insert into dining_categories (id, hotel_id, name) values
  ('00000100-0000-0000-0000-00000000dc01', '00000100-0000-0000-0000-00000000ff01', 'Fine dining');
insert into restaurants (id, hotel_id, category_id, name, active) values
  ('00000100-0000-0000-0000-0000000da001', '00000100-0000-0000-0000-00000000ff01', '00000100-0000-0000-0000-00000000dc01', 'Trattoria 100', true);

create temp table test_ids (label text, id uuid);
grant select on test_ids to authenticated, anon;

set local role anon;

select lives_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 2, 'Senza glutine') $$,
  'a guest with a valid session can request an experience booking'
);
reset role;
select is(
  (select row(hotel_id, experience_id, stay_id, room_number, guest_name, party_size, source, confirmation_status, special_requests)
   from experience_reservation_requests where stay_id = '00000100-0000-0000-0000-0000000a0c01'),
  row(
    '00000100-0000-0000-0000-00000000ff01'::uuid, '00000100-0000-0000-0000-0000000ea001'::uuid, '00000100-0000-0000-0000-0000000a0c01'::uuid,
    '301'::text, 'Guestoni'::text, 2::int, 'guest'::text, 'pending'::text, 'Senza glutine'::text
  ),
  'the row was stamped with the stay''s own hotel/room/guest name server-side, source=guest, status=pending'
);
insert into test_ids (label, id) select 'booking_10', id from experience_reservation_requests where stay_id = '00000100-0000-0000-0000-0000000a0c01' and reservation_time = '10:00';
set local role anon;

select throws_ok(
  $$ select create_experience_reservation_request('not-a-real-token', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 2, null) $$,
  '28000', null, 'an unknown token is rejected as invalid_session'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-checked-out', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 2, null) $$,
  '28000', null, 'a checked-out stay''s token is rejected the same as an unknown one'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-expired', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 2, null) $$,
  '28000', null, 'an expired session token is rejected as invalid_session'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-no-module', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 2, null) $$,
  '42501', null, 'a guest at a hotel without Experiences enabled cannot submit a reservation'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea099', current_date + 1, '10:00', 2, null) $$,
  '22023', null, 'a guest cannot book an experience belonging to a different hotel'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea002', current_date + 1, '10:00', 2, null) $$,
  '22023', null, 'a guest cannot book an experience that has been deactivated'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 0, null) $$,
  '22023', null, 'party_size must be at least 1'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', null, null) $$,
  '22023', null, 'party_size cannot be null'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 21, null) $$,
  '22023', null, 'party_size over the upper bound (20) is rejected'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', null, '10:00', 2, null) $$,
  '22023', null, 'reservation_date cannot be null'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, null, 2, null) $$,
  '22023', null, 'reservation_time cannot be null'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 2, repeat('x', 501)) $$,
  '22023', null, 'special_requests over 500 characters is rejected'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date - 1, '10:00', 2, null) $$,
  '22023', null, 'a reservation_date in the past is rejected'
);
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 10, '10:00', 2, null) $$,
  '22023', null, 'a reservation_date after the stay''s own check_out_at is rejected'
);

select lives_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '15:00', 4, 'prima chiamata') $$,
  'first submission for a new date/time succeeds'
);
select is(
  (select id from create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '15:00', 4, 'seconda chiamata')),
  (select id from create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '15:00', 4, 'terza chiamata')),
  'two resubmissions of the identical stay/experience/date/time both return the same existing row'
);
reset role;
select is(
  (select count(*)::int from experience_reservation_requests
   where stay_id = '00000100-0000-0000-0000-0000000a0c01' and reservation_time = '15:00'),
  1,
  'the duplicate submission did not create a second row'
);
select isnt(
  (select last_seen_at from guest_requests_guest_sessions where token_hash = encode(digest('exp100-token-valid', 'sha256'), 'hex')),
  null,
  'the guest session''s last_seen_at was updated on a successful submission'
);

insert into auth.users (id) values ('00000100-0000-0000-0000-000000000a01');
insert into profiles (id, full_name) values ('00000100-0000-0000-0000-000000000a01', 'Staff 100');
set local role authenticated;
set local request.jwt.claim.sub = '00000100-0000-0000-0000-000000000a01';
select throws_ok(
  $$ select create_experience_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '10:00', 2, null) $$,
  '42501', null, 'authenticated (non-anon) callers cannot execute this guest-only RPC either'
);
reset role;

set local role anon;
select throws_ok(
  $$ insert into experience_reservation_requests (hotel_id, experience_id, guest_name, party_size, reservation_date, reservation_time, source)
     values ('00000100-0000-0000-0000-00000000ff01', '00000100-0000-0000-0000-0000000ea001', 'Hijack', 2, current_date + 1, '10:00', 'guest') $$,
  '42501', null, 'anon still cannot insert into experience_reservation_requests directly, only through the RPC'
);

select is(
  (select count(*)::int from list_my_experience_reservations('exp100-token-valid')),
  2,
  'list_my_experience_reservations returns exactly this stay''s two bookings (10:00 and 15:00)'
);

select lives_ok(
  $$ select cancel_experience_reservation('exp100-token-valid', (select id from test_ids where label = 'booking_10')) $$,
  'the guest can cancel their own pending booking'
);
select throws_ok(
  $$ select cancel_experience_reservation('exp100-token-valid', (select id from test_ids where label = 'booking_10')) $$,
  '22023', null, 'cancelling an already-cancelled booking is rejected'
);

select lives_ok(
  $$ select create_experience_reservation_request('exp100-token-other-guest', '00000100-0000-0000-0000-0000000ea001', current_date + 1, '18:00', 1, null) $$,
  'a second, unrelated guest creates their own booking'
);
reset role;
insert into test_ids (label, id) select 'other_guest_booking', id from experience_reservation_requests where stay_id = '00000100-0000-0000-0000-0000000a0c04';
set local role anon;
select throws_ok(
  $$ select cancel_experience_reservation('exp100-token-valid', (select id from test_ids where label = 'other_guest_booking')) $$,
  '22023', null, 'a guest cannot cancel a different stay''s booking (stay_id mismatch -> not found)'
);

select lives_ok(
  $$ select cancel_dining_reservation('exp100-token-valid', (select id from create_dining_reservation_request('exp100-token-valid', '00000100-0000-0000-0000-0000000da001', current_date + 1, '20:00', 2, null))) $$,
  'cancel_dining_reservation (backfilled) still works for anon exactly as before'
);
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000100-0000-0000-0000-000000000a01';
select throws_ok(
  $$ select cancel_dining_reservation('exp100-token-valid', '00000000-0000-0000-0000-000000000000') $$,
  '42501', null, 'authenticated no longer has EXECUTE on cancel_dining_reservation (grant tightened by the backfill)'
);
reset role;

select * from finish();
rollback;
