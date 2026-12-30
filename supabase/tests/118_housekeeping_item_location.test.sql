-- 20261230246000_housekeeping_item_location: a manager can set where an
-- item is kept, only within the same property, and a location in use can't
-- be deleted.
begin;
create extension if not exists pgtap;
select plan(5);

insert into organizations (id, name, slug) values
  ('00000118-0000-0000-0000-000000000001', 'Org 118', 'org-118');
insert into properties (id, organization_id, name, slug) values
  ('00000118-0000-0000-0000-0000000000f1', '00000118-0000-0000-0000-000000000001', 'Property 118 A', 'property-118-a'),
  ('00000118-0000-0000-0000-0000000000f2', '00000118-0000-0000-0000-000000000001', 'Property 118 B', 'property-118-b');
insert into property_modules (property_id, module_id, enabled)
select '00000118-0000-0000-0000-0000000000f1', id, true from modules where slug = 'housekeeping'
on conflict (property_id, module_id) do update set enabled = true;

insert into auth.users (id) values ('00000118-0000-0000-0000-000000000a01');
insert into profiles (id, full_name) values ('00000118-0000-0000-0000-000000000a01', 'Admin 118');
insert into memberships (profile_id, property_id, role_id, status)
select '00000118-0000-0000-0000-000000000a01', '00000118-0000-0000-0000-0000000000f1', id, 'active'
from roles where slug = 'property_admin';

insert into housekeeping_storage_locations (id, property_id, name) values
  ('00000118-0000-0000-0000-00000000ca01', '00000118-0000-0000-0000-0000000000f1', 'Magazzino A'),
  ('00000118-0000-0000-0000-00000000ca02', '00000118-0000-0000-0000-0000000000f2', 'Magazzino B');

set local role authenticated;
set local request.jwt.claim.sub = '00000118-0000-0000-0000-000000000a01';

select lives_ok(
  $$ insert into housekeeping_inventory_items (property_id, name, storage_location_id, storage_detail)
     values ('00000118-0000-0000-0000-0000000000f1', 'Sapone', '00000118-0000-0000-0000-00000000ca01', 'Scaffale B') $$,
  'a manager can create an item with its position'
);
select throws_ok(
  $$ update housekeeping_inventory_items set storage_location_id = '00000118-0000-0000-0000-00000000ca02' where name = 'Sapone' $$,
  '23503', null,
  'a location of another property is rejected'
);
select throws_ok(
  $$ delete from housekeeping_storage_locations where id = '00000118-0000-0000-0000-00000000ca01' $$,
  '23503', null,
  'a location in use by an item cannot be deleted'
);
select lives_ok(
  $$ update housekeeping_inventory_items set storage_location_id = null, storage_detail = '' where name = 'Sapone' $$,
  'the position can be cleared'
);
select lives_ok(
  $$ delete from housekeeping_storage_locations where id = '00000118-0000-0000-0000-00000000ca01' $$,
  'the location can then be deleted'
);

select * from finish();
rollback;
