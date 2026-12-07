-- 20261207190000_transfers_driver_trip_tracking (Fase 5 -- Homisuite
-- Roadmap, "Transfer", step 3 of 4): driver assignment, trip status, and
-- the public guest tracking page. See the migration's own header for the
-- scope decisions (no separate trip-status-event log, no separate guest
-- tracking token -- transfers.id itself is the link).
--
-- Covers: transfer_drivers' own RLS (partner-owned, cross-partner denied);
-- partner_assign_driver's guards (cross-partner driver, inactive driver,
-- wrong transfer status, reassignment, cross-partner caller);
-- partner_update_trip_status's one-step-at-a-time state machine (invalid
-- value, skipping a step, going backward, cross-partner caller, correct
-- timestamp stamping); and get_transfer_tracking's anon-readable, curated
-- shape (with/without a driver assigned, and an unknown id returning zero
-- rows rather than an error).
begin;
create extension if not exists pgtap;
select plan(22);

insert into hotels (id, name, timezone, active) values
  ('00000107-0000-0000-0000-00000000ff01', 'Hotel Step3 QA', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into service_partners (id, kind, name) values
  ('00000107-0000-0000-0000-00000000bb01', 'taxi_company', 'Taxi Company Uno'),
  ('00000107-0000-0000-0000-00000000bb02', 'taxi_company', 'Taxi Company Due');

insert into auth.users (id) values
  ('00000107-0000-0000-0000-00000000a010'), -- PU1, linked to TC1
  ('00000107-0000-0000-0000-00000000a011'); -- PU2, linked to TC2
insert into service_partner_users (id, auth_user_id, service_partner_id, full_name, active) values
  ('00000107-0000-0000-0000-00000000f001', '00000107-0000-0000-0000-00000000a010', '00000107-0000-0000-0000-00000000bb01', 'Partner Uno', true),
  ('00000107-0000-0000-0000-00000000f002', '00000107-0000-0000-0000-00000000a011', '00000107-0000-0000-0000-00000000bb02', 'Partner Due', true);

insert into transfers (id, hotel_id, taxi_company_id, status, guest_first_name, guest_last_name, pax, transfer_date, transfer_time, direction, route_from, route_to) values
  ('00000107-0000-0000-0000-0000000c0001', '00000107-0000-0000-0000-00000000ff01', '00000107-0000-0000-0000-00000000bb01', 'confirmed', 'Mario', 'Rossi', 2, current_date + 2, '09:00', 'arrival', 'Aeroporto', 'Hotel'),
  ('00000107-0000-0000-0000-0000000c0002', '00000107-0000-0000-0000-00000000ff01', '00000107-0000-0000-0000-00000000bb01', 'awaiting_taxi', 'Luigi', 'Verdi', 2, current_date + 2, '10:00', 'arrival', 'Aeroporto', 'Hotel'),
  ('00000107-0000-0000-0000-0000000c0003', '00000107-0000-0000-0000-00000000ff01', '00000107-0000-0000-0000-00000000bb01', 'assigned', 'Anna', 'Bianchi', 1, current_date + 2, '11:00', 'arrival', 'Aeroporto', 'Hotel');

-- === transfer_drivers RLS ===

set local role authenticated;
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a010';
select lives_ok(
  $$ insert into transfer_drivers (id, service_partner_id, name, phone, vehicle_info) values ('00000107-0000-0000-0000-00000000d001', '00000107-0000-0000-0000-00000000bb01', 'Giuseppe', '3331112222', 'Fiat 500X bianca') $$,
  'PU1 (TC1) can create a driver for its own partner'
);
select lives_ok(
  $$ insert into transfer_drivers (id, service_partner_id, name, phone) values ('00000107-0000-0000-0000-00000000d002', '00000107-0000-0000-0000-00000000bb01', 'Carlo', '3334445555') $$,
  'PU1 (TC1) creates a second driver'
);
update transfer_drivers set active = false where id = '00000107-0000-0000-0000-00000000d002';
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a011';
select throws_ok(
  $$ insert into transfer_drivers (service_partner_id, name, phone) values ('00000107-0000-0000-0000-00000000bb01', 'Denied', '000') $$,
  '42501', null, 'PU2 (TC2) cannot create a driver under TC1''s service_partner_id (RLS with check)'
);
select lives_ok(
  $$ insert into transfer_drivers (id, service_partner_id, name, phone) values ('00000107-0000-0000-0000-00000000d003', '00000107-0000-0000-0000-00000000bb02', 'Marco', '3336667777') $$,
  'PU2 (TC2) creates its own driver (unrelated to TC1)'
);
reset role;

-- === partner_assign_driver ===

set local role authenticated;
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a010';
select lives_ok(
  $$ select partner_assign_driver('00000107-0000-0000-0000-0000000c0001', '00000107-0000-0000-0000-00000000d001') $$,
  'PU1 assigns an active own driver to a confirmed transfer'
);
reset role;
select is(
  (select row(status, driver_id) from transfers where id = '00000107-0000-0000-0000-0000000c0001'),
  row('assigned'::text, '00000107-0000-0000-0000-00000000d001'::uuid),
  'the transfer flipped to assigned with the right driver_id'
);
set local role authenticated;
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a010';
select throws_ok(
  $$ select partner_assign_driver('00000107-0000-0000-0000-0000000c0001', '00000107-0000-0000-0000-00000000d003') $$,
  '22023', null, 'assigning a driver that belongs to a different taxi company is rejected'
);
select throws_ok(
  $$ select partner_assign_driver('00000107-0000-0000-0000-0000000c0001', '00000107-0000-0000-0000-00000000d002') $$,
  '22023', null, 'assigning an inactive driver is rejected'
);
select throws_ok(
  $$ select partner_assign_driver('00000107-0000-0000-0000-0000000c0002', '00000107-0000-0000-0000-00000000d001') $$,
  '22023', null, 'assigning a driver to a still-awaiting_taxi transfer is rejected'
);
select lives_ok(
  $$ select partner_assign_driver('00000107-0000-0000-0000-0000000c0001', '00000107-0000-0000-0000-00000000d001') $$,
  'reassigning the same (already-assigned) transfer to a driver is allowed'
);
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a011';
select throws_ok(
  $$ select partner_assign_driver('00000107-0000-0000-0000-0000000c0001', '00000107-0000-0000-0000-00000000d001') $$,
  '42501', null, 'an unrelated taxi company (TC2) cannot assign a driver to TC1''s transfer'
);
reset role;

-- === partner_update_trip_status ===

update transfers set driver_id = '00000107-0000-0000-0000-00000000d001' where id = '00000107-0000-0000-0000-0000000c0003';

set local role authenticated;
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a010';
select throws_ok(
  $$ select partner_update_trip_status('00000107-0000-0000-0000-0000000c0003', 'nonsense') $$,
  '22023', null, 'an invalid trip status value is rejected'
);
select throws_ok(
  $$ select partner_update_trip_status('00000107-0000-0000-0000-0000000c0003', 'completed') $$,
  '22023', null, 'skipping in_progress and jumping straight to completed is rejected'
);
select lives_ok(
  $$ select partner_update_trip_status('00000107-0000-0000-0000-0000000c0003', 'in_progress') $$,
  'assigned -> in_progress succeeds'
);
reset role;
select is(
  (select (trip_started_at is not null and trip_completed_at is null and status = 'in_progress') from transfers where id = '00000107-0000-0000-0000-0000000c0003'),
  true,
  'trip_started_at was stamped, trip_completed_at stays null, status is in_progress'
);
set local role authenticated;
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a010';
select lives_ok(
  $$ select partner_update_trip_status('00000107-0000-0000-0000-0000000c0003', 'completed') $$,
  'in_progress -> completed succeeds'
);
select throws_ok(
  $$ select partner_update_trip_status('00000107-0000-0000-0000-0000000c0003', 'in_progress') $$,
  '22023', null, 'going back to in_progress once completed is rejected'
);
set local request.jwt.claim.sub = '00000107-0000-0000-0000-00000000a011';
select throws_ok(
  $$ select partner_update_trip_status('00000107-0000-0000-0000-0000000c0001', 'in_progress') $$,
  '42501', null, 'an unrelated taxi company cannot update TC1''s trip status'
);
reset role;
select is(
  (select trip_completed_at is not null from transfers where id = '00000107-0000-0000-0000-0000000c0003'),
  true,
  'trip_completed_at was stamped on completion'
);

-- === get_transfer_tracking ===

set local role anon;
select is(
  (select row(status, driver_name, driver_phone) from get_transfer_tracking('00000107-0000-0000-0000-0000000c0003')),
  row('completed'::text, 'Giuseppe'::text, '3331112222'::text),
  'anon reads the completed transfer''s tracking info, including driver name/phone'
);
select is(
  (select driver_name from get_transfer_tracking('00000107-0000-0000-0000-0000000c0002')),
  null::text,
  'a transfer with no driver assigned yet shows no driver name'
);
select is(
  (select count(*)::int from get_transfer_tracking('00000000-0000-0000-0000-000000000000')),
  0,
  'an unknown transfer id returns zero rows, not an error'
);
reset role;

select * from finish();
rollback;
