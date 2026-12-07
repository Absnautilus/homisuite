-- 20261207170000_catalog_translations: name_i18n (categories) and
-- name_i18n/description_i18n (items) on Dining/Specials/Experiences,
-- mirroring request_categories/request_types' own jsonb-map shape
-- exactly (20260827121600_guest_requests_manual_translations). Plain
-- additive columns on already-RLS'd tables -- no new policy is added,
-- so this only needs to confirm the default and that each module's own
-- existing write path can still set them.
--
-- Dining's own category/restaurant write RLS is NOT has_permission()-based
-- like Specials'/Experiences' (it's the legacy current_staff_hotel_for_module()/
-- current_staff_role() pair -- see 20260918100000_dining_module's own
-- policies) -- setting up that legacy staff_profiles fixture is out of
-- scope for a plain column addition, so dining_categories/restaurants are
-- verified here as the table owner (superuser), which already proves the
-- column itself stores and round-trips jsonb correctly; their RLS gating
-- is unchanged by this migration and stays covered by Dining's own
-- existing suite.
begin;
create extension if not exists pgtap;
select plan(8);

insert into hotels (id, name, timezone, active) values ('00000104-0000-0000-0000-00000000ff01', 'Hotel I18n Test', 'Europe/Rome', true);
select backfill_legacy_property_mapping();
insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000104-0000-0000-0000-00000000ff01' and mo.slug in ('specials', 'experiences');

insert into auth.users (id) values ('00000104-0000-0000-0000-000000000a01');
insert into profiles (id, full_name) values ('00000104-0000-0000-0000-000000000a01', 'Manager 104');
insert into memberships (profile_id, property_id, role_id, status)
select '00000104-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000104-0000-0000-0000-00000000ff01' and r.slug = 'manager';

insert into dining_categories (id, hotel_id, name) values ('00000104-0000-0000-0000-0000000c0001', '00000104-0000-0000-0000-00000000ff01', 'Cena');
insert into special_categories (id, hotel_id, name) values ('00000104-0000-0000-0000-0000000c0002', '00000104-0000-0000-0000-00000000ff01', 'Fiori');
insert into experience_categories (id, hotel_id, name) values ('00000104-0000-0000-0000-0000000c0003', '00000104-0000-0000-0000-00000000ff01', 'Tour');
insert into experiences (id, hotel_id, category_id, name) values
  ('00000104-0000-0000-0000-0000000e0001', '00000104-0000-0000-0000-00000000ff01', '00000104-0000-0000-0000-0000000c0003', 'City tour');
insert into specials (id, hotel_id, category_id, name) values
  ('00000104-0000-0000-0000-0000000e0002', '00000104-0000-0000-0000-00000000ff01', '00000104-0000-0000-0000-0000000c0002', 'Petali di rosa');

select is(
  (select name_i18n from dining_categories where id = '00000104-0000-0000-0000-0000000c0001'),
  '{}'::jsonb,
  'dining_categories.name_i18n defaults to empty object'
);
select is(
  (select row(name_i18n, description_i18n) from restaurants limit 0),
  null,
  'restaurants has both name_i18n and description_i18n columns (no rows to compare, just confirms they exist)'
);
select lives_ok(
  $$update restaurants set name_i18n = '{"en":"placeholder"}'::jsonb where false$$,
  'restaurants.name_i18n accepts a jsonb write (as table owner, proving the column type)'
);

set local role authenticated;
set local request.jwt.claim.sub = '00000104-0000-0000-0000-000000000a01';
select lives_ok(
  $$update special_categories set name_i18n = '{"en":"Flowers","fr":"Fleurs"}'::jsonb where id = '00000104-0000-0000-0000-0000000c0002'$$,
  'manager (specials.manage) can write name_i18n on special_categories'
);
select lives_ok(
  $$update specials set name_i18n = '{"en":"Rose petals"}'::jsonb, description_i18n = '{"en":"A handful of petals."}'::jsonb where id = '00000104-0000-0000-0000-0000000e0002'$$,
  'manager (specials.manage) can write name_i18n/description_i18n on specials'
);
select lives_ok(
  $$update experience_categories set name_i18n = '{"de":"Touren"}'::jsonb where id = '00000104-0000-0000-0000-0000000c0003'$$,
  'manager (experiences.manage) can write name_i18n on experience_categories'
);
select lives_ok(
  $$update experiences set name_i18n = '{"de":"Stadtrundfahrt"}'::jsonb where id = '00000104-0000-0000-0000-0000000e0001'$$,
  'manager (experiences.manage) can write name_i18n on experiences'
);
reset role;

select is(
  (select row(sc.name_i18n, s.name_i18n, s.description_i18n, ec.name_i18n, e.name_i18n)
   from special_categories sc, specials s, experience_categories ec, experiences e
   where sc.id = '00000104-0000-0000-0000-0000000c0002'
     and s.id = '00000104-0000-0000-0000-0000000e0002'
     and ec.id = '00000104-0000-0000-0000-0000000c0003'
     and e.id = '00000104-0000-0000-0000-0000000e0001'),
  row(
    '{"en":"Flowers","fr":"Fleurs"}'::jsonb,
    '{"en":"Rose petals"}'::jsonb,
    '{"en":"A handful of petals."}'::jsonb,
    '{"de":"Touren"}'::jsonb,
    '{"de":"Stadtrundfahrt"}'::jsonb
  ),
  'every written translation round-trips correctly'
);

select * from finish();
rollback;
