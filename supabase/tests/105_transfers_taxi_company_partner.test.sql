-- 20261207180000_transfers_taxi_company_partner (Fase 5 -- Homisuite
-- Roadmap, "Transfer", step 2 of 4): the taxi-company side, reusing
-- Partner Hub (service_partners/service_partner_users), per the user's
-- explicit instruction. See the migration's own header for the pre-
-- existing dining.manage-only permission gap it fixes along the way.
--
-- Covers: service_partners.kind accepting 'taxi_company' (and still
-- rejecting junk); service_partners_manage/service_partner_users_manage
-- now accepting experiences.manage/transfers.manage, not just
-- dining.manage (with a regression check that dining.manage alone still
-- works); set_primary_taxi_company's own permission/kind guards;
-- accept_transfer_request leaving transfers.taxi_company_id unassigned
-- regardless of the hotel's primary_taxi_company_id (20261214203500
-- retired that auto-stamp in favor of several simultaneously-active
-- companies -- see that migration's own header) and
-- assign_transfer_taxi_company picking one manually afterward;
-- partner_respond_to_transfer's
-- guarded status transition (invalid status, cross-partner isolation,
-- already-decided); and the new transfers_partner_read/hotels_partner_read
-- read-side isolation between two unrelated taxi companies.
begin;
create extension if not exists pgtap;
select plan(30);

insert into hotels (id, name, timezone, active) values
  ('00000105-0000-0000-0000-00000000ff01', 'Hotel Transfer QA Uno', 'Europe/Rome', true),
  ('00000105-0000-0000-0000-00000000ff02', 'Hotel Transfer QA Due', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id in ('00000105-0000-0000-0000-00000000ff01', '00000105-0000-0000-0000-00000000ff02')
  and mo.slug in ('transfers', 'dining', 'experiences');

insert into roles (id, slug, display_name, scope, is_system, rank) values
  ('00000105-0000-0000-0000-0000000e0e01', 'qa105_dining_only', 'QA105 Dining Only', 'property', false, 11),
  ('00000105-0000-0000-0000-0000000e0e02', 'qa105_experiences_only', 'QA105 Experiences Only', 'property', false, 12),
  ('00000105-0000-0000-0000-0000000e0e03', 'qa105_transfers_only', 'QA105 Transfers Only', 'property', false, 13);
insert into role_permissions (role_id, permission_id)
select '00000105-0000-0000-0000-0000000e0e01'::uuid, id from permissions where slug = 'dining.manage'
union all
select '00000105-0000-0000-0000-0000000e0e02'::uuid, id from permissions where slug = 'experiences.manage'
union all
select '00000105-0000-0000-0000-0000000e0e03'::uuid, id from permissions where slug = 'transfers.manage';

insert into auth.users (id) values
  ('00000105-0000-0000-0000-000000000a01'), -- property_admin (full) at H1
  ('00000105-0000-0000-0000-000000000a02'), -- receptionist (view only) at H1 and H2
  ('00000105-0000-0000-0000-000000000a03'), -- qa105_dining_only
  ('00000105-0000-0000-0000-000000000a04'), -- qa105_experiences_only
  ('00000105-0000-0000-0000-000000000a05'), -- qa105_transfers_only
  ('00000105-0000-0000-0000-00000000a012'); -- a fresh service_partner_users auth row
insert into profiles (id, full_name) values
  ('00000105-0000-0000-0000-000000000a01', 'Admin 105'),
  ('00000105-0000-0000-0000-000000000a02', 'Reception 105'),
  ('00000105-0000-0000-0000-000000000a03', 'QA105 Dining'),
  ('00000105-0000-0000-0000-000000000a04', 'QA105 Experiences'),
  ('00000105-0000-0000-0000-000000000a05', 'QA105 Transfers');
insert into memberships (profile_id, property_id, role_id, status)
select '00000105-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000105-0000-0000-0000-00000000ff01' and r.slug = 'property_admin';
insert into memberships (profile_id, property_id, role_id, status)
select '00000105-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000105-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';
insert into memberships (profile_id, property_id, role_id, status)
select '00000105-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000105-0000-0000-0000-00000000ff02' and r.slug = 'receptionist';
insert into memberships (profile_id, property_id, role_id, status)
select '00000105-0000-0000-0000-000000000a03', m.platform_property_id, '00000105-0000-0000-0000-0000000e0e01', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000105-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000105-0000-0000-0000-000000000a04', m.platform_property_id, '00000105-0000-0000-0000-0000000e0e02', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000105-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000105-0000-0000-0000-000000000a05', m.platform_property_id, '00000105-0000-0000-0000-0000000e0e03', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000105-0000-0000-0000-00000000ff01';

insert into service_partners (id, kind, name) values
  ('00000105-0000-0000-0000-00000000bb01', 'taxi_company', 'Taxi Company Uno'),
  ('00000105-0000-0000-0000-00000000bb02', 'taxi_company', 'Taxi Company Due'),
  ('00000105-0000-0000-0000-00000000bb03', 'restaurant', 'Ristorante Non Taxi');

insert into auth.users (id) values
  ('00000105-0000-0000-0000-00000000a010'), -- PU1, linked to TC1
  ('00000105-0000-0000-0000-00000000a011'); -- PU2, linked to TC2
insert into service_partner_users (id, auth_user_id, service_partner_id, full_name, active) values
  ('00000105-0000-0000-0000-00000000f001', '00000105-0000-0000-0000-00000000a010', '00000105-0000-0000-0000-00000000bb01', 'Partner Uno', true),
  ('00000105-0000-0000-0000-00000000f002', '00000105-0000-0000-0000-00000000a011', '00000105-0000-0000-0000-00000000bb02', 'Partner Due', true);

-- TC1 is an active company for H1 (20261214203500's replacement for a
-- single primary_taxi_company_id) -- needed for assign_transfer_taxi_company
-- to accept it below; TC2 is deliberately NOT linked to H1, used later to
-- confirm assignment rejects a company the hotel doesn't currently use.
insert into service_partner_terms (service_partner_id, hotel_id, active) values
  ('00000105-0000-0000-0000-00000000bb01', '00000105-0000-0000-0000-00000000ff01', true);

create temp table test_ids (label text, id uuid);
grant select, insert on test_ids to authenticated, anon;

select is(
  (select kind from service_partners where id = '00000105-0000-0000-0000-00000000bb01'),
  'taxi_company',
  'service_partners.kind accepts the new taxi_company value'
);
select throws_ok(
  $$ insert into service_partners (kind, name) values ('drone', 'Nope') $$,
  '23514', null, 'the widened kind check still rejects an unknown kind'
);

-- service_partners_manage / service_partner_users_manage: each single-
-- permission role can now manage partner accounts on its own, not just
-- dining.manage.
set local role authenticated;
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a03';
select lives_ok(
  $$ insert into service_partners (id, kind, name) values ('00000105-0000-0000-0000-00000000bb04', 'restaurant', 'QA105 Dining Insert') $$,
  'dining.manage alone can still create a service_partners row (regression)'
);
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a04';
select lives_ok(
  $$ insert into service_partners (id, kind, name) values ('00000105-0000-0000-0000-00000000bb05', 'experience_operator', 'QA105 Experiences Insert') $$,
  'experiences.manage alone can now create a service_partners row (the gap this fixes)'
);
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a05';
select lives_ok(
  $$ insert into service_partners (id, kind, name) values ('00000105-0000-0000-0000-00000000bb06', 'taxi_company', 'QA105 Transfers Insert') $$,
  'transfers.manage alone can now create a service_partners row (the gap this fixes)'
);
select lives_ok(
  $$ insert into service_partner_users (auth_user_id, service_partner_id, full_name)
     values ('00000105-0000-0000-0000-00000000a012', '00000105-0000-0000-0000-00000000bb06', 'QA105 Transfers Partner User') $$,
  'transfers.manage alone can now also insert a service_partner_users row (the gap this fixes)'
);
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a02';
select throws_ok(
  $$ insert into service_partners (kind, name) values ('taxi_company', 'Denied') $$,
  '42501', null, 'transfers.view (no manage) still cannot create a service_partners row'
);
reset role;

-- set_primary_taxi_company
set local role authenticated;
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a05';
select lives_ok(
  $$ select set_primary_taxi_company('00000105-0000-0000-0000-00000000ff01', '00000105-0000-0000-0000-00000000bb01') $$,
  'transfers.manage staff sets the hotel''s primary taxi company'
);
reset role;
select is(
  (select primary_taxi_company_id from hotels where id = '00000105-0000-0000-0000-00000000ff01'),
  '00000105-0000-0000-0000-00000000bb01'::uuid,
  'the hotel row was actually stamped with TC1'
);
set local role authenticated;
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a05';
select throws_ok(
  $$ select set_primary_taxi_company('00000105-0000-0000-0000-00000000ff01', '00000105-0000-0000-0000-00000000bb03') $$,
  '22023', null, 'a restaurant-kind partner is rejected as a primary taxi company'
);
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a02';
select throws_ok(
  $$ select set_primary_taxi_company('00000105-0000-0000-0000-00000000ff01', '00000105-0000-0000-0000-00000000bb01') $$,
  '42501', null, 'transfers.view (no manage) cannot set the primary taxi company'
);
reset role;

-- transfer_requests -> accept_transfer_request, exercising the new
-- taxi_company_id stamping (H1 has a primary taxi company; H2 does not).
set local role anon;
select lives_ok(
  $$ select create_transfer_request('hotel-transfer-qa-uno', 'Mario', 'Rossi', 'mario105@test.it', '3331234567', 2, current_date + 5, '10:00', 'arrival', 'Aeroporto', 'Hotel') $$,
  'guest request on H1 (has a primary taxi company)'
);
select lives_ok(
  $$ select create_transfer_request('hotel-transfer-qa-due', 'Luigi', 'Verdi', 'luigi105@test.it', '3339876543', 2, current_date + 5, '10:00', 'arrival', 'Aeroporto', 'Hotel') $$,
  'guest request on H2 (has no primary taxi company)'
);
reset role;

insert into test_ids select 'req_h1', id from transfer_requests where guest_email = 'mario105@test.it';
insert into test_ids select 'req_h2', id from transfer_requests where guest_email = 'luigi105@test.it';

set local role authenticated;
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a02';
select lives_ok(
  $$ select accept_transfer_request((select id from test_ids where label = 'req_h1')) $$,
  'receptionist (view) accepts the H1 request'
);
select lives_ok(
  $$ select accept_transfer_request((select id from test_ids where label = 'req_h2')) $$,
  'receptionist (view) accepts the H2 request'
);
reset role;

insert into test_ids select 'xfer_h1', id from transfers where request_id = (select id from test_ids where label = 'req_h1');
insert into test_ids select 'xfer_h2', id from transfers where request_id = (select id from test_ids where label = 'req_h2');

select is(
  (select taxi_company_id from transfers where id = (select id from test_ids where label = 'xfer_h1')),
  null::uuid,
  'the H1 transfer starts unassigned too -- accept_transfer_request no longer reads primary_taxi_company_id'
);
select is(
  (select taxi_company_id from transfers where id = (select id from test_ids where label = 'xfer_h2')),
  null::uuid,
  'the H2 transfer stays unassigned (no active taxi company linked) -- step 1 behavior preserved'
);

-- assign_transfer_taxi_company: the manual "step 4" pick this migration adds.
set local role authenticated;
set local request.jwt.claim.sub = '00000105-0000-0000-0000-000000000a05';
select throws_ok(
  $$ select assign_transfer_taxi_company((select id from test_ids where label = 'xfer_h1'), '00000105-0000-0000-0000-00000000bb02') $$,
  '22023', null, 'TC2 is rejected -- it has no active service_partner_terms row for H1'
);
select lives_ok(
  $$ select assign_transfer_taxi_company((select id from test_ids where label = 'xfer_h1'), '00000105-0000-0000-0000-00000000bb01') $$,
  'TC1 is accepted -- it does have an active row for H1'
);
reset role;
select is(
  (select taxi_company_id from transfers where id = (select id from test_ids where label = 'xfer_h1')),
  '00000105-0000-0000-0000-00000000bb01'::uuid,
  'the H1 transfer now carries TC1 after the manual assignment'
);

-- partner_respond_to_transfer + partner-side read, keyed off TC1/PU1 vs
-- TC2/PU2.
set local role authenticated;
set local request.jwt.claim.sub = '00000105-0000-0000-0000-00000000a010';
select throws_ok(
  $$ select partner_respond_to_transfer((select id from test_ids where label = 'xfer_h1'), 'sideways') $$,
  '22023', null, 'an invalid response status is rejected'
);
set local request.jwt.claim.sub = '00000105-0000-0000-0000-00000000a011';
select throws_ok(
  $$ select partner_respond_to_transfer((select id from test_ids where label = 'xfer_h1'), 'confirmed') $$,
  '42501', null, 'an unrelated taxi company (TC2/PU2) cannot respond to TC1''s transfer'
);
set local request.jwt.claim.sub = '00000105-0000-0000-0000-00000000a010';
select lives_ok(
  $$ select partner_respond_to_transfer((select id from test_ids where label = 'xfer_h1'), 'confirmed', 'Auto bianca, arrivo 10 min prima') $$,
  'TC1/PU1 confirms its own transfer'
);
reset role;
select is(
  (select row(status, taxi_response_note) from transfers where id = (select id from test_ids where label = 'xfer_h1')),
  row('confirmed'::text, 'Auto bianca, arrivo 10 min prima'::text),
  'the transfer row was stamped with the new status and the partner''s note'
);
set local role authenticated;
set local request.jwt.claim.sub = '00000105-0000-0000-0000-00000000a010';
select throws_ok(
  $$ select partner_respond_to_transfer((select id from test_ids where label = 'xfer_h1'), 'rejected_by_taxi') $$,
  '22023', null, 'responding again to an already-decided transfer is rejected'
);

-- partner read isolation
select is(
  (select count(*)::int from transfers where id = (select id from test_ids where label = 'xfer_h1')),
  1,
  'TC1/PU1 sees its own (H1) transfer'
);
select is(
  (select count(*)::int from transfers where id = (select id from test_ids where label = 'xfer_h2')),
  0,
  'TC1/PU1 does not see H2''s unassigned transfer'
);
select is(
  (select name from hotels where id = '00000105-0000-0000-0000-00000000ff01'),
  'Hotel Transfer QA Uno',
  'TC1/PU1 can read H1''s hotel name (hotels_partner_read via taxi_company_id)'
);
set local request.jwt.claim.sub = '00000105-0000-0000-0000-00000000a011';
select is(
  (select count(*)::int from transfers where id = (select id from test_ids where label = 'xfer_h1')),
  0,
  'TC2/PU2 does not see TC1''s (H1) transfer'
);
select is(
  (select count(*)::int from hotels where id = '00000105-0000-0000-0000-00000000ff01'),
  0,
  'TC2/PU2 cannot read H1''s hotel name either'
);
reset role;

select * from finish();
rollback;
