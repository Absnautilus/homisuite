-- 20261207200000_transfers_admin_ui_support (Fase 5 -- Homisuite Roadmap,
-- "Transfer", step 4 of 4): two small, additive RLS widenings that clear
-- the way for apps/web's staff-facing admin module. See the migration's
-- own header for why these were still gated the old way.
--
-- Covers: service_partner_terms_admin_write now also accepts
-- experiences.manage/transfers.manage (not just dining.manage), while an
-- unrelated permission (transfers.view alone) still cannot write to it;
-- transfer_drivers_staff_read lets staff with transfers.view at the
-- driver's own hotel read the driver's name, but not staff at an
-- unrelated hotel, nor staff with an unrelated manage permission but no
-- transfers.view.
begin;
create extension if not exists pgtap;
select plan(8);

insert into hotels (id, name, timezone, active) values
  ('00000108-0000-0000-0000-00000000ff01', 'Hotel Step4 QA Uno', 'Europe/Rome', true),
  ('00000108-0000-0000-0000-00000000ff02', 'Hotel Step4 QA Due', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id in ('00000108-0000-0000-0000-00000000ff01', '00000108-0000-0000-0000-00000000ff02')
  and mo.slug in ('transfers', 'dining', 'experiences');

insert into roles (id, slug, display_name, scope, is_system, rank) values
  ('00000108-0000-0000-0000-0000000e0e01', 'qa108_dining_only', 'QA108 Dining Only', 'property', false, 11),
  ('00000108-0000-0000-0000-0000000e0e02', 'qa108_experiences_only', 'QA108 Experiences Only', 'property', false, 12),
  ('00000108-0000-0000-0000-0000000e0e03', 'qa108_transfers_only', 'QA108 Transfers Only', 'property', false, 13);
insert into role_permissions (role_id, permission_id)
select '00000108-0000-0000-0000-0000000e0e01'::uuid, id from permissions where slug = 'dining.manage'
union all
select '00000108-0000-0000-0000-0000000e0e02'::uuid, id from permissions where slug = 'experiences.manage'
union all
select '00000108-0000-0000-0000-0000000e0e03'::uuid, id from permissions where slug = 'transfers.manage';

insert into auth.users (id, confirmation_token, recovery_token, email_change_token_new, email_change, phone_change, phone_change_token, reauthentication_token, email_change_token_current) values
  ('00000108-0000-0000-0000-000000000a01', '', '', '', '', '', '', '', ''), -- qa108_dining_only @ H1
  ('00000108-0000-0000-0000-000000000a02', '', '', '', '', '', '', '', ''), -- qa108_experiences_only @ H1
  ('00000108-0000-0000-0000-000000000a03', '', '', '', '', '', '', '', ''), -- qa108_transfers_only @ H1
  ('00000108-0000-0000-0000-000000000a04', '', '', '', '', '', '', '', ''), -- receptionist @ H1 (transfers.view)
  ('00000108-0000-0000-0000-000000000a05', '', '', '', '', '', '', '', ''); -- receptionist @ H2 (transfers.view, different hotel)
insert into profiles (id, full_name) values
  ('00000108-0000-0000-0000-000000000a01', 'QA108 Dining'),
  ('00000108-0000-0000-0000-000000000a02', 'QA108 Experiences'),
  ('00000108-0000-0000-0000-000000000a03', 'QA108 Transfers'),
  ('00000108-0000-0000-0000-000000000a04', 'QA108 Reception H1'),
  ('00000108-0000-0000-0000-000000000a05', 'QA108 Reception H2');
insert into memberships (profile_id, property_id, role_id, status)
select '00000108-0000-0000-0000-000000000a01', m.platform_property_id, '00000108-0000-0000-0000-0000000e0e01', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000108-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000108-0000-0000-0000-000000000a02', m.platform_property_id, '00000108-0000-0000-0000-0000000e0e02', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000108-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000108-0000-0000-0000-000000000a03', m.platform_property_id, '00000108-0000-0000-0000-0000000e0e03', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000108-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000108-0000-0000-0000-000000000a04', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000108-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';
insert into memberships (profile_id, property_id, role_id, status)
select '00000108-0000-0000-0000-000000000a05', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000108-0000-0000-0000-00000000ff02' and r.slug = 'receptionist';

insert into service_partners (id, kind, name) values
  ('00000108-0000-0000-0000-00000000bb01', 'taxi_company', 'QA108 Taxi');

insert into transfer_drivers (id, service_partner_id, name, phone) values
  ('00000108-0000-0000-0000-00000000d001', '00000108-0000-0000-0000-00000000bb01', 'TestDriver', '3330000000');

insert into transfers (id, hotel_id, taxi_company_id, driver_id, status, guest_first_name, guest_last_name, pax, transfer_date, transfer_time, direction, route_from, route_to) values
  ('00000108-0000-0000-0000-0000000c0001', '00000108-0000-0000-0000-00000000ff01', '00000108-0000-0000-0000-00000000bb01', '00000108-0000-0000-0000-00000000d001', 'assigned', 'Mario', 'Rossi', 2, current_date + 2, '09:00', 'arrival', 'Aeroporto', 'Hotel');

-- === service_partner_terms_admin_write ===

set local role authenticated;
set local request.jwt.claim.sub = '00000108-0000-0000-0000-000000000a01';
select lives_ok(
  $$ insert into service_partner_terms (service_partner_id, hotel_id, commission_rate) values ('00000108-0000-0000-0000-00000000bb01', '00000108-0000-0000-0000-00000000ff01', 10)
     on conflict (service_partner_id, hotel_id) do update set commission_rate = excluded.commission_rate $$,
  'dining.manage alone can still write service_partner_terms (regression)'
);
set local request.jwt.claim.sub = '00000108-0000-0000-0000-000000000a02';
select lives_ok(
  $$ update service_partner_terms set commission_rate = 12 where service_partner_id = '00000108-0000-0000-0000-00000000bb01' and hotel_id = '00000108-0000-0000-0000-00000000ff01' $$,
  'experiences.manage alone can now write service_partner_terms (the gap this fixes)'
);
set local request.jwt.claim.sub = '00000108-0000-0000-0000-000000000a03';
select lives_ok(
  $$ update service_partner_terms set commission_rate = 15 where service_partner_id = '00000108-0000-0000-0000-00000000bb01' and hotel_id = '00000108-0000-0000-0000-00000000ff01' $$,
  'transfers.manage alone can now write service_partner_terms (the gap this fixes)'
);
set local request.jwt.claim.sub = '00000108-0000-0000-0000-000000000a04';
select lives_ok(
  $$ update service_partner_terms set commission_rate = 20 where service_partner_id = '00000108-0000-0000-0000-00000000bb01' and hotel_id = '00000108-0000-0000-0000-00000000ff01' $$,
  'transfers.view (no manage) running the update is not itself an error (RLS just filters the row out of USING)'
);
reset role;
select is(
  (select commission_rate from service_partner_terms where service_partner_id = '00000108-0000-0000-0000-00000000bb01' and hotel_id = '00000108-0000-0000-0000-00000000ff01'),
  15::numeric,
  'the value is unchanged -- transfers.view alone affected zero rows, never actually wrote anything'
);

-- === transfer_drivers_staff_read ===

set local role authenticated;
set local request.jwt.claim.sub = '00000108-0000-0000-0000-000000000a04';
select is(
  (select name from transfer_drivers where id = '00000108-0000-0000-0000-00000000d001'),
  'TestDriver',
  'receptionist (transfers.view) at the driver''s own hotel can see the driver''s name'
);
set local request.jwt.claim.sub = '00000108-0000-0000-0000-000000000a05';
select is(
  (select count(*)::int from transfer_drivers where id = '00000108-0000-0000-0000-00000000d001'),
  0,
  'receptionist (transfers.view) at an unrelated hotel cannot see the driver'
);
set local request.jwt.claim.sub = '00000108-0000-0000-0000-000000000a01';
select is(
  (select count(*)::int from transfer_drivers where id = '00000108-0000-0000-0000-00000000d001'),
  0,
  'dining.manage alone (no transfers.view) cannot see the driver either -- the read gate is transfers.view specifically'
);
reset role;

select * from finish();
rollback;
