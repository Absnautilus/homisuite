-- 20261207140000_transfers_module_step1 (Fase 5 -- Homisuite Roadmap,
-- "Transfer", step 1 of 4): hotel-facing half -- route/pricing catalog,
-- public guest request intake and hotel accept/reject review. Native
-- build (user's explicit choice after the FromTo repo audit), not a port
-- -- see the migration's own header for the full rationale, including why
-- guest intake is a public per-hotel-slug RPC rather than a stay-token
-- flow like Dining/Experiences/Specials use.
--
-- Covers: the public catalog (anon read, admin-only write), the pricing
-- function (day/night x pax-band lookup), the guest intake RPC's full
-- validation surface, the zero-grant-vs-RLS distinction on
-- transfer_requests, and accept_transfer_request's atomic request->
-- transfer transition (including its already-decided guard).
begin;
create extension if not exists pgtap;
select plan(24);

insert into hotels (id, name, timezone, active) values
  ('00000102-0000-0000-0000-00000000ff01', 'Hotel Transfer Test', 'Europe/Rome', true),
  ('00000102-0000-0000-0000-00000000ff02', 'Hotel Senza Transfer', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000102-0000-0000-0000-00000000ff01' and mo.slug = 'transfers';

insert into transfer_routes (id, hotel_id, point_label, point_category, price_tiers, active) values
  ('00000102-0000-0000-0000-0000000e0001', '00000102-0000-0000-0000-00000000ff01', 'Aeroporto Marco Polo', 'airport',
   '{"day": {"1-4": 95, "5": 105, "6": 110, "7": 115, "8": 120}, "night": {"1-4": 105, "5": 115, "6": 120, "7": 125, "8": 130}}'::jsonb, true),
  ('00000102-0000-0000-0000-0000000e0002', '00000102-0000-0000-0000-00000000ff01', 'Discontinued point', 'other',
   '{"day": {}, "night": {}}'::jsonb, false),
  ('00000102-0000-0000-0000-0000000e0099', '00000102-0000-0000-0000-00000000ff02', 'Other hotel point', 'airport',
   '{"day": {}, "night": {}}'::jsonb, true);

insert into auth.users (id) values
  ('00000102-0000-0000-0000-000000000a01'),
  ('00000102-0000-0000-0000-000000000a02'),
  ('00000102-0000-0000-0000-000000000a03');
insert into profiles (id, full_name) values
  ('00000102-0000-0000-0000-000000000a01', 'Admin 102'),
  ('00000102-0000-0000-0000-000000000a02', 'Reception 102'),
  ('00000102-0000-0000-0000-000000000a03', 'No Access 102');
insert into memberships (profile_id, property_id, role_id, status)
select '00000102-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000102-0000-0000-0000-00000000ff01' and r.slug = 'property_admin';
insert into memberships (profile_id, property_id, role_id, status)
select '00000102-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000102-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';

create temp table test_ids (label text, id uuid);
grant select, insert on test_ids to authenticated, anon;

set local role anon;
select is(
  (select count(*)::int from transfer_routes where id = '00000102-0000-0000-0000-0000000e0001'),
  1,
  'anon reads the public transfer_routes catalog once the module is enabled'
);

select throws_ok(
  $$ select create_transfer_request('no-such-hotel-slug', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'Aeroporto Marco Polo', 'Hotel Transfer Test') $$,
  '22023', null, 'an unknown hotel slug is rejected'
);

select throws_ok(
  $$ select create_transfer_request('hotel-senza-transfer', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'X', 'Y') $$,
  '42501', null, 'a hotel without transfers enabled rejects the request'
);

select lives_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'mario102@test.it', '3331234567', 3, current_date + 5, '10:00', 'arrival', 'Aeroporto Marco Polo', 'Hotel Transfer Test', null, null, 0,0,0,0, '00000102-0000-0000-0000-0000000e0001') $$,
  'a guest can submit a transfer request for a known route'
);
reset role;
select is(
  (select row(hotel_id, status, guest_first_name, guest_last_name, pax, direction, quoted_price, is_night_service)
   from transfer_requests where guest_email = 'mario102@test.it'),
  row(
    '00000102-0000-0000-0000-00000000ff01'::uuid, 'pending'::text, 'Mario'::text, 'Rossi'::text, 3::int, 'arrival'::text, 95::numeric, false
  ),
  'the row was stamped correctly: pending status, day-rate price for pax 3 via the 1-4 band'
);
insert into test_ids (label, id) select 'req_1', id from transfer_requests where guest_email = 'mario102@test.it';
set local role anon;

select lives_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Luigi', 'Verdi', 'luigi102@test.it', '3339876543', 6, current_date + 5, '23:30', 'departure', 'Hotel Transfer Test', 'Aeroporto Marco Polo', null, null, 0,0,0,0, '00000102-0000-0000-0000-0000000e0001') $$,
  'a guest can submit a night-time, 6-pax departure request'
);
reset role;
select is(
  (select row(quoted_price, is_night_service) from transfer_requests where guest_email = 'luigi102@test.it'),
  row(120::numeric, true),
  'night rate + the 6-pax band were both applied correctly'
);
set local role anon;

select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'm@test.it', '3331234567', 0, current_date + 5, '10:00', 'arrival', 'X', 'Y') $$,
  '22023', null, 'pax below 1 is rejected'
);
select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date - 1, '10:00', 'arrival', 'X', 'Y') $$,
  '22023', null, 'a transfer_date in the past is rejected'
);
select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'sideways', 'X', 'Y') $$,
  '22023', null, 'an invalid direction is rejected'
);
select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'X', 'Y', null, null, 0,0,0,0, '00000102-0000-0000-0000-0000000e0099') $$,
  '22023', null, 'a route belonging to a different hotel is rejected'
);
select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'X', 'Y', null, null, 0,0,0,0, '00000102-0000-0000-0000-0000000e0002') $$,
  '22023', null, 'an inactive route is rejected'
);
select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'X', 'Y', null, null, 0,0,0,0, null, null, null, null, null, repeat('x', 1001)) $$,
  '22023', null, 'notes over 1000 characters is rejected'
);
select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', '', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'X', 'Y') $$,
  '22023', null, 'an empty guest first name is rejected'
);
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000102-0000-0000-0000-000000000a01';
select throws_ok(
  $$ select create_transfer_request('hotel-transfer-test', 'Mario', 'Rossi', 'm@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'X', 'Y') $$,
  '42501', null, 'authenticated (non-anon) callers cannot execute this public guest-only RPC either'
);

select lives_ok(
  $$insert into transfer_routes (hotel_id, point_label) values ('00000102-0000-0000-0000-00000000ff01', 'Stazione Santa Lucia')$$,
  'property_admin (manage) can add a route to the catalog'
);

set local request.jwt.claim.sub = '00000102-0000-0000-0000-000000000a02';
select throws_ok(
  $$insert into transfer_routes (hotel_id, point_label) values ('00000102-0000-0000-0000-00000000ff01', 'Denied')$$,
  '42501', null, 'receptionist (view only) cannot write the catalog'
);

select lives_ok(
  $$ select accept_transfer_request((select id from test_ids where label = 'req_1')) $$,
  'receptionist (view) accepts a pending request'
);
select is(
  (select status from transfer_requests where id = (select id from test_ids where label = 'req_1')),
  'accepted',
  'the request''s own status flipped to accepted'
);
select is(
  (select row(hotel_id, status, guest_first_name, pax, request_id)
   from transfers where request_id = (select id from test_ids where label = 'req_1')),
  row('00000102-0000-0000-0000-00000000ff01'::uuid, 'awaiting_taxi'::text, 'Mario'::text, 3::int, (select id from test_ids where label = 'req_1')),
  'the accepted request produced a transfers row in awaiting_taxi, copied correctly'
);
select throws_ok(
  $$ select accept_transfer_request((select id from test_ids where label = 'req_1')) $$,
  '22023', null, 'accepting an already-decided request is rejected'
);

set local request.jwt.claim.sub = '00000102-0000-0000-0000-000000000a03';
select is(
  (select count(*)::int from transfer_requests),
  0,
  'staff with no transfers.view sees no requests at all'
);
select throws_ok(
  $$ select accept_transfer_request((select id from test_ids where label = 'req_1')) $$,
  '42501', null, 'staff with no transfers.view cannot accept a request either'
);
reset role;

set local role anon;
select throws_ok(
  $$select count(*)::int from transfer_requests$$,
  '42501', null, 'anon has zero grant on transfer_requests -- rejected before RLS'
);
reset role;

select * from finish();
rollback;
