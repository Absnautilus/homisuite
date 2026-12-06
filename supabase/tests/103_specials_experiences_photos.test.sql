-- 20261207160000_specials_experiences_photos: per the user's own explicit
-- request, Specials and Experiences categories AND items get the same
-- photo-upload idiom Dining categories already have
-- (20261117120000_dining_category_photos) -- four buckets (one per
-- module per purpose), each gated by that module's own has_property_access
-- (read) / has_permission(*.manage) (write) pair, object path always
-- `<hotel_id>/<entity_id>`. Direct `delete from storage.objects` is NOT
-- tested here: Supabase's own protect_delete trigger blocks it
-- unconditionally for every role regardless of RLS (object removal only
-- ever happens through the real Storage API's remove() call, which is
-- what actually consults these policies for a delete) -- same caveat
-- the Dining migration's own header already notes.
begin;
create extension if not exists pgtap;
select plan(9);

insert into hotels (id, name, timezone, active) values ('00000103-0000-0000-0000-00000000ff01', 'Hotel Photos Test', 'Europe/Rome', true);
select backfill_legacy_property_mapping();
insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000103-0000-0000-0000-00000000ff01' and mo.slug in ('specials', 'experiences');

insert into auth.users (id) values
  ('00000103-0000-0000-0000-000000000a01'),
  ('00000103-0000-0000-0000-000000000a02');
insert into profiles (id, full_name) values
  ('00000103-0000-0000-0000-000000000a01', 'Manager 103'),
  ('00000103-0000-0000-0000-000000000a02', 'Reception 103');
insert into memberships (profile_id, property_id, role_id, status)
select '00000103-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000103-0000-0000-0000-00000000ff01' and r.slug = 'manager';
insert into memberships (profile_id, property_id, role_id, status)
select '00000103-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000103-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';

set local role authenticated;
set local request.jwt.claim.sub = '00000103-0000-0000-0000-000000000a01';
select lives_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('specials-category-photos', '00000103-0000-0000-0000-00000000ff01/cat1', '00000103-0000-0000-0000-000000000a01')$$,
  'manager (specials.manage) can insert a specials category photo object'
);
select lives_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('specials-item-photos', '00000103-0000-0000-0000-00000000ff01/item1', '00000103-0000-0000-0000-000000000a01')$$,
  'manager (specials.manage) can insert a specials item photo object'
);
select lives_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('experiences-category-photos', '00000103-0000-0000-0000-00000000ff01/ecat1', '00000103-0000-0000-0000-000000000a01')$$,
  'manager (experiences.manage) can insert an experiences category photo object'
);
select lives_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('experiences-item-photos', '00000103-0000-0000-0000-00000000ff01/eitem1', '00000103-0000-0000-0000-000000000a01')$$,
  'manager (experiences.manage) can insert an experiences item photo object'
);
select lives_ok(
  $$update storage.objects set metadata = '{"x":1}'::jsonb where bucket_id = 'specials-category-photos' and name = '00000103-0000-0000-0000-00000000ff01/cat1'$$,
  'manager can update (overwrite) a specials category photo object'
);
select lives_ok(
  $$select count(*)::int from storage.objects where bucket_id = 'specials-category-photos' and name = '00000103-0000-0000-0000-00000000ff01/cat1'$$,
  'manager can select the object back'
);

set local request.jwt.claim.sub = '00000103-0000-0000-0000-000000000a02';
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('specials-category-photos', '00000103-0000-0000-0000-00000000ff01/cat2', '00000103-0000-0000-0000-000000000a02')$$,
  '42501', null, 'receptionist (view only, no specials.manage) cannot insert a specials category photo'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('experiences-item-photos', '00000103-0000-0000-0000-00000000ff01/eitem2', '00000103-0000-0000-0000-000000000a02')$$,
  '42501', null, 'receptionist (view only, no experiences.manage) cannot insert an experiences item photo'
);
select lives_ok(
  $$select count(*)::int from storage.objects where bucket_id = 'specials-category-photos' and name = '00000103-0000-0000-0000-00000000ff01/cat1'$$,
  'receptionist (has property access) can still select existing objects -- the select policy only checks has_property_access, not *.manage'
);
reset role;

select * from finish();
rollback;
