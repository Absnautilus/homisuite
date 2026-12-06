-- 20261207130000_specials_module + 20261207131000_special_order_guest_rpcs
-- (Fase 4 -- Homisuite Roadmap, "Experiences & Specials"): the Specials
-- half. A small catalog of room-orderable items (cake, pastries, rose
-- petals, flowers -- the user's own examples) with a guest_requests-style
-- claim/fulfill workflow, but explicitly NOT a capacity/concurrency model
-- (unlike Experiences) -- claim/complete is a plain RLS-backed guarded
-- UPDATE, not a dedicated RPC. Covers: the public catalog (anon/guest
-- read, admin-only write), the staff claim race-guard, the zero-grant-vs-
-- RLS distinction on special_orders, and the full guest create/list/cancel
-- lifecycle (which, unlike Dining/Experiences, has no reservation_date/
-- reservation_time and no idempotency guard -- see the guest RPCs'
-- migration header for why).
begin;
create extension if not exists pgtap;
select plan(31);

insert into hotels (id, name, timezone, active) values
  ('00000101-0000-0000-0000-00000000ff01', 'Hotel Specials Test', 'Europe/Rome', true),
  ('00000101-0000-0000-0000-00000000ff02', 'Hotel Senza Specials', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000101-0000-0000-0000-00000000ff01' and mo.slug = 'specials';

insert into rooms (id, hotel_id, room_number) values
  ('00000101-0000-0000-0000-0000000a0b01', '00000101-0000-0000-0000-00000000ff01', '401'),
  ('00000101-0000-0000-0000-0000000a0b02', '00000101-0000-0000-0000-00000000ff02', '103'),
  ('00000101-0000-0000-0000-0000000a0b03', '00000101-0000-0000-0000-00000000ff01', '402');

insert into stays (id, hotel_id, room_id, guest_last_name, check_in_at, check_out_at, status) values
  ('00000101-0000-0000-0000-0000000a0c01', '00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-0000000a0b01', 'Guestoni', now() - interval '1 day', now() + interval '2 days', 'active'),
  ('00000101-0000-0000-0000-0000000a0c02', '00000101-0000-0000-0000-00000000ff02', '00000101-0000-0000-0000-0000000a0b02', 'NoSpecials', now() - interval '1 day', now() + interval '2 days', 'active'),
  ('00000101-0000-0000-0000-0000000a0c03', '00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-0000000a0b01', 'CheckedOut', now() - interval '5 days', now() - interval '1 day', 'active'),
  ('00000101-0000-0000-0000-0000000a0c04', '00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-0000000a0b03', 'OtherGuest', now() - interval '1 day', now() + interval '2 days', 'active');

insert into guest_requests_guest_sessions (stay_id, token_hash, expires_at) values
  ('00000101-0000-0000-0000-0000000a0c01', encode(digest('sp101-token-valid', 'sha256'), 'hex'), now() + interval '1 day'),
  ('00000101-0000-0000-0000-0000000a0c02', encode(digest('sp101-token-no-module', 'sha256'), 'hex'), now() + interval '1 day'),
  ('00000101-0000-0000-0000-0000000a0c03', encode(digest('sp101-token-checked-out', 'sha256'), 'hex'), now() + interval '1 day'),
  ('00000101-0000-0000-0000-0000000a0c01', encode(digest('sp101-token-expired', 'sha256'), 'hex'), now() - interval '1 hour'),
  ('00000101-0000-0000-0000-0000000a0c04', encode(digest('sp101-token-other-guest', 'sha256'), 'hex'), now() + interval '1 day');

insert into special_categories (id, hotel_id, name) values
  ('00000101-0000-0000-0000-00000000cc01', '00000101-0000-0000-0000-00000000ff01', 'Dolci'),
  ('00000101-0000-0000-0000-00000000cc02', '00000101-0000-0000-0000-00000000ff02', 'Altro');
insert into specials (id, hotel_id, category_id, name, allows_quantity, active) values
  ('00000101-0000-0000-0000-0000000e5001', '00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-00000000cc01', 'Pasticcini', true, true),
  ('00000101-0000-0000-0000-0000000e5002', '00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-00000000cc01', 'Petali di rosa', false, true),
  ('00000101-0000-0000-0000-0000000e5003', '00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-00000000cc01', 'Discontinuato', false, false),
  ('00000101-0000-0000-0000-0000000e5099', '00000101-0000-0000-0000-00000000ff02', '00000101-0000-0000-0000-00000000cc02', 'Altrove', false, true);

create temp table test_ids (label text, id uuid);
grant select, insert on test_ids to authenticated, anon;

set local role anon;
select is(
  (select count(*)::int from specials where id = '00000101-0000-0000-0000-0000000e5001'),
  1,
  'anon reads the public specials catalog once the module is enabled'
);
reset role;

insert into auth.users (id) values
  ('00000101-0000-0000-0000-000000000a01'),
  ('00000101-0000-0000-0000-000000000a02'),
  ('00000101-0000-0000-0000-000000000a03');
insert into profiles (id, full_name) values
  ('00000101-0000-0000-0000-000000000a01', 'Admin 101'),
  ('00000101-0000-0000-0000-000000000a02', 'Reception 101'),
  ('00000101-0000-0000-0000-000000000a03', 'No Access 101');
insert into memberships (profile_id, property_id, role_id, status)
select '00000101-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000101-0000-0000-0000-00000000ff01' and r.slug = 'property_admin';
insert into memberships (profile_id, property_id, role_id, status)
select '00000101-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000101-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';

set local role authenticated;
set local request.jwt.claim.sub = '00000101-0000-0000-0000-000000000a01';
select lives_ok(
  $$insert into specials (hotel_id, category_id, name, allows_quantity) values ('00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-00000000cc01', 'Fiori', false)$$,
  'property_admin (manage) can add an item to the catalog'
);

set local request.jwt.claim.sub = '00000101-0000-0000-0000-000000000a02';
select throws_ok(
  $$insert into special_categories (hotel_id, name) values ('00000101-0000-0000-0000-00000000ff01', 'Denied')$$,
  '42501', null, 'receptionist (view only) cannot write the catalog'
);
select lives_ok(
  $$insert into special_orders (hotel_id, special_id, guest_name, note) values ('00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-0000000e5001', 'Phone order', 'una dozzina')$$,
  'receptionist (view) can enter a phone-in order directly'
);
reset role;
insert into test_ids (label, id) select 'staff_order', id from special_orders where guest_name = 'Phone order';
set local role authenticated;
set local request.jwt.claim.sub = '00000101-0000-0000-0000-000000000a02';

select lives_ok(
  $$update special_orders set status = 'in_progress', accepted_by = '00000101-0000-0000-0000-000000000a02', accepted_at = now() where id = (select id from test_ids where label = 'staff_order') and status = 'requested'$$,
  'receptionist claims the order via a guarded UPDATE'
);

with attempt as (
  update special_orders set accepted_by = '00000101-0000-0000-0000-000000000a02'
    where id = (select id from test_ids where label = 'staff_order') and status = 'requested'
    returning 1 as hit
)
insert into test_ids (label, id) select 'reclaim_attempt', null from attempt;

select is(
  (select count(*)::int from test_ids where label = 'reclaim_attempt'),
  0,
  're-claiming an already-claimed order (status no longer requested) affects zero rows -- the race guard'
);

set local request.jwt.claim.sub = '00000101-0000-0000-0000-000000000a03';
select is(
  (select count(*)::int from special_orders),
  0,
  'staff with no specials.view sees no orders at all'
);
reset role;

set local role anon;
select throws_ok(
  $$select count(*)::int from special_orders$$,
  '42501', null, 'anon has zero grant on special_orders -- rejected before RLS'
);

select lives_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5001', 6, 'Senza zucchero') $$,
  'a guest with a valid session can order a quantity-allowed item'
);
reset role;
select is(
  (select row(hotel_id, special_id, stay_id, room_number, guest_name, quantity, note, source, status)
   from special_orders where stay_id = '00000101-0000-0000-0000-0000000a0c01' and quantity = 6),
  row(
    '00000101-0000-0000-0000-00000000ff01'::uuid, '00000101-0000-0000-0000-0000000e5001'::uuid, '00000101-0000-0000-0000-0000000a0c01'::uuid,
    '401'::text, 'Guestoni'::text, 6::int, 'Senza zucchero'::text, 'guest'::text, 'requested'::text
  ),
  'the row was stamped with the stay''s own hotel/room/guest name server-side, source=guest, status=requested'
);
insert into test_ids (label, id) select 'guest_order_1', id from special_orders where stay_id = '00000101-0000-0000-0000-0000000a0c01' and quantity = 6;
set local role anon;

select throws_ok(
  $$ select create_special_order_request('not-a-real-token', '00000101-0000-0000-0000-0000000e5001', null, null) $$,
  '28000', null, 'an unknown token is rejected as invalid_session'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-checked-out', '00000101-0000-0000-0000-0000000e5001', null, null) $$,
  '28000', null, 'a checked-out stay''s token is rejected the same as an unknown one'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-expired', '00000101-0000-0000-0000-0000000e5001', null, null) $$,
  '28000', null, 'an expired session token is rejected as invalid_session'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-no-module', '00000101-0000-0000-0000-0000000e5001', null, null) $$,
  '42501', null, 'a guest at a hotel without Specials enabled cannot submit an order'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5099', null, null) $$,
  '22023', null, 'a guest cannot order an item belonging to a different hotel'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5003', null, null) $$,
  '22023', null, 'a guest cannot order an item that has been deactivated'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5001', 0, null) $$,
  '22023', null, 'quantity below 1 is rejected'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5001', 51, null) $$,
  '22023', null, 'quantity over the upper bound (50) is rejected'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5002', 2, null) $$,
  '22023', null, 'a quantity cannot be given for an item that does not allow it'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5001', 1, repeat('x', 501)) $$,
  '22023', null, 'note over 500 characters is rejected'
);
select lives_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5002', null, null) $$,
  'an item that does not allow quantity can be ordered with no quantity at all'
);
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5001', null, null, current_date - 1, '18:00') $$,
  '22023', null, 'a requested_date in the past is rejected'
);
select lives_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5001', null, null, current_date + 3, '19:30') $$,
  'a guest can schedule an order for a future date/time'
);
reset role;
select is(
  (select row(requested_date, requested_time, booking_number) from special_orders where stay_id = '00000101-0000-0000-0000-0000000a0c01' and requested_time = '19:30'),
  row((current_date + 3), '19:30'::time, null::text),
  'the scheduled date/time were stamped; booking_number stays null (guest orders never set it)'
);

insert into auth.users (id) values ('00000101-0000-0000-0000-000000000a04');
insert into profiles (id, full_name) values ('00000101-0000-0000-0000-000000000a04', 'Staff 101b');
set local role authenticated;
set local request.jwt.claim.sub = '00000101-0000-0000-0000-000000000a04';
select throws_ok(
  $$ select create_special_order_request('sp101-token-valid', '00000101-0000-0000-0000-0000000e5001', null, null) $$,
  '42501', null, 'authenticated (non-anon) callers cannot execute this guest-only RPC either'
);
reset role;

set local role anon;
select throws_ok(
  $$ insert into special_orders (hotel_id, special_id, guest_name, source)
     values ('00000101-0000-0000-0000-00000000ff01', '00000101-0000-0000-0000-0000000e5001', 'Hijack', 'guest') $$,
  '42501', null, 'anon still cannot insert into special_orders directly, only through the RPC'
);

select is(
  (select count(*)::int from list_my_special_orders('sp101-token-valid')),
  3,
  'list_my_special_orders returns exactly this stay''s three orders (incl. the scheduled one)'
);

select lives_ok(
  $$ select cancel_special_order('sp101-token-valid', (select id from test_ids where label = 'guest_order_1')) $$,
  'the guest can cancel their own order'
);
select throws_ok(
  $$ select cancel_special_order('sp101-token-valid', (select id from test_ids where label = 'guest_order_1')) $$,
  '22023', null, 'cancelling an already-cancelled order is rejected'
);

select lives_ok(
  $$ select create_special_order_request('sp101-token-other-guest', '00000101-0000-0000-0000-0000000e5001', null, null) $$,
  'a second, unrelated guest creates their own order'
);
reset role;
insert into test_ids (label, id) select 'other_guest_order', id from special_orders where stay_id = '00000101-0000-0000-0000-0000000a0c04';
set local role anon;
select throws_ok(
  $$ select cancel_special_order('sp101-token-valid', (select id from test_ids where label = 'other_guest_order')) $$,
  '22023', null, 'a guest cannot cancel a different stay''s order (stay_id mismatch -> not found)'
);
reset role;

select * from finish();
rollback;
