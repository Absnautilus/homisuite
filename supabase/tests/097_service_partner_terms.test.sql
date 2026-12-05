-- 20261206120000_service_partner_terms (Fase 3 -- Homisuite Roadmap,
-- "Generalizzazione di Partner Hub"): a hotel's commercial relationship
-- with a service_partners row (contact info, commission terms), replacing
-- the dining-only restaurant_operational_profiles. Covers the schema/RLS
-- itself, the two bridge functions (ensure_restaurant_partner,
-- get_restaurant_operational_profile), and save_restaurant_management's
-- auto-provisioning of the partner link.
begin;
create extension if not exists pgtap;
select plan(11);

-- Fixture: R1 already has operational data under the old shape (simulated
-- here directly, since restaurant_operational_profiles no longer exists --
-- this exercises the ongoing behavior the migration's one-time backfill
-- already proved live). R2 has neither a partner link nor any terms yet,
-- to exercise save_restaurant_management's lazy auto-provisioning path.
insert into hotels (id, name, timezone, active) values
  ('00000097-0000-0000-0000-00000000ff01', 'Partner Terms Test Hotel', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000097-0000-0000-0000-00000000ff01' and mo.slug = 'dining';

insert into auth.users (id) values
  ('00000097-0000-0000-0000-000000000a01'), -- dining admin, hotel-A (Team-bridged: has a staff_profiles row too)
  ('00000097-0000-0000-0000-000000000a02'); -- no access anywhere
insert into profiles (id, full_name) values
  ('00000097-0000-0000-0000-000000000a01', 'Dining Admin 097'),
  ('00000097-0000-0000-0000-000000000a02', 'No Access 097');
insert into staff_profiles (id, hotel_id, auth_user_id, name, role, active) values
  ('00000097-0000-0000-0000-0000000af001', '00000097-0000-0000-0000-00000000ff01', '00000097-0000-0000-0000-000000000a01', 'Dining Admin 097', 'admin', true);
insert into memberships (profile_id, property_id, role_id, status)
select '00000097-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000097-0000-0000-0000-00000000ff01' and r.slug = 'property_admin';

insert into dining_categories (id, hotel_id, name) values
  ('00000097-0000-0000-0000-00000000cc01', '00000097-0000-0000-0000-00000000ff01', 'Test category');
insert into restaurants (id, hotel_id, category_id, name) values
  ('00000097-0000-0000-0000-0000000ea001', '00000097-0000-0000-0000-00000000ff01', '00000097-0000-0000-0000-00000000cc01', 'Trattoria Da Test'),
  ('00000097-0000-0000-0000-0000000ea002', '00000097-0000-0000-0000-00000000ff01', '00000097-0000-0000-0000-00000000cc01', 'Pizzeria Nuova');
insert into service_partners (id, kind, name) values ('00000097-0000-0000-0000-00000000bb01', 'restaurant', 'Trattoria Da Test');
update restaurants set partner_id = '00000097-0000-0000-0000-00000000bb01' where id = '00000097-0000-0000-0000-0000000ea001';
insert into service_partner_terms (service_partner_id, hotel_id, contact_person, commercial_agreement, commission_rate) values
  ('00000097-0000-0000-0000-00000000bb01', '00000097-0000-0000-0000-00000000ff01', 'Mario', 'partner_commission', 12.50);

select ok(
  (select partner_id from restaurants where id = '00000097-0000-0000-0000-0000000ea001') is not null,
  'a restaurant with commercial terms is linked to a service_partners row'
);

set local role authenticated;
set local request.jwt.claim.sub = '00000097-0000-0000-0000-000000000a01';

select is(
  (select row(contact_person, commercial_agreement) from get_restaurant_operational_profile('00000097-0000-0000-0000-0000000ea001'))::text,
  row('Mario', 'partner_commission')::text,
  'get_restaurant_operational_profile reads the terms by restaurant_id'
);
select is(
  (select count(*)::int from get_restaurant_operational_profile('00000097-0000-0000-0000-0000000ea002')),
  0,
  'a restaurant with no terms yet returns no profile'
);

select lives_ok(
  $$select save_restaurant_management(
    '00000097-0000-0000-0000-0000000ea002', 'Pizzeria Nuova', 'Pizza', 2::smallint, 5::smallint,
    null, null, null, null, '{}', false, 0, null, null, null, true,
    '0591234567', 'pizzeria@test.it', null, 'phone', 'Luigi', 'partner_no_commission', null,
    'Note', null, null)$$,
  'dining.manage can save management for a restaurant with no partner link yet'
);
select ok(
  (select partner_id from restaurants where id = '00000097-0000-0000-0000-0000000ea002') is not null,
  'save_restaurant_management auto-provisions the partner link lazily'
);

select lives_ok(
  $$select save_restaurant_management(
    '00000097-0000-0000-0000-0000000ea001', 'Trattoria Da Test', 'Italiana', 2::smallint, 5::smallint,
    null, null, null, null, '{}', false, 0, null, null, null, true,
    '0599999999', null, null, 'phone', 'Mario', 'partner_commission', 18.0,
    null, null, null)$$,
  'saving again for an existing link updates service_partner_terms in place (on conflict)'
);
select is(
  (select commission_rate from get_restaurant_operational_profile('00000097-0000-0000-0000-0000000ea001')),
  18.0,
  'the update replaced the old commission_rate'
);

select is(
  ensure_restaurant_partner('00000097-0000-0000-0000-0000000ea001'),
  (select partner_id from restaurants where id = '00000097-0000-0000-0000-0000000ea001'),
  'ensure_restaurant_partner is idempotent -- returns the existing link rather than creating a new one'
);

set local request.jwt.claim.sub = '00000097-0000-0000-0000-000000000a02';
select is(
  (select count(*)::int from service_partner_terms),
  0,
  'staff without dining.manage anywhere sees no commercial terms at all'
);

reset role;

select ok(
  not exists (select 1 from pg_tables where tablename = 'restaurant_operational_profiles'),
  'restaurant_operational_profiles was retired by this migration'
);
select ok(
  (select count(*)::int from pg_proc where proname = 'save_restaurant_management') = 1,
  'save_restaurant_management has exactly one overload (the pre-existing 28/29-arg ambiguity was cleaned up alongside this migration)'
);

select * from finish();
rollback;
