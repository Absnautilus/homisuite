-- 20261230243000_housekeeping_warehouse: order flow up to immagazzinato,
-- mandatory storage location, and stock kept in step.
begin;
create extension if not exists pgtap;
select plan(18);

insert into organizations(id, name, slug) values ('11600000-0000-0000-0000-000000000001', 'Test warehouse', 'test-warehouse');
insert into properties(id, organization_id, name, slug) values
  ('11600000-0000-0000-0000-000000000002', '11600000-0000-0000-0000-000000000001', 'Property A', 'warehouse-a'),
  ('11600000-0000-0000-0000-000000000003', '11600000-0000-0000-0000-000000000001', 'Property B', 'warehouse-b');
insert into housekeeping_suppliers(id, property_id, name) values
  ('11600000-0000-0000-0000-000000000004', '11600000-0000-0000-0000-000000000002', 'Supplier');
insert into housekeeping_inventory_items(id, property_id, name, stock_quantity) values
  ('11600000-0000-0000-0000-000000000005', '11600000-0000-0000-0000-000000000002', 'Towels', 10),
  ('11600000-0000-0000-0000-000000000006', '11600000-0000-0000-0000-000000000002', 'Soap', 0);
insert into housekeeping_storage_locations(id, property_id, name) values
  ('11600000-0000-0000-0000-000000000007', '11600000-0000-0000-0000-000000000002', 'Basement'),
  ('11600000-0000-0000-0000-000000000008', '11600000-0000-0000-0000-000000000003', 'Other property');
insert into housekeeping_supplier_orders(id, property_id, supplier_id, item_description, quantity) values
  ('11600000-0000-0000-0000-000000000009', '11600000-0000-0000-0000-000000000002', '11600000-0000-0000-0000-000000000004', 'Towels', 5);

select throws_ok($$update housekeeping_supplier_orders set status = 'ricevuto' where id = '11600000-0000-0000-0000-000000000009'$$, '23514', null, 'ricevuto is gone');
select lives_ok($$update housekeeping_supplier_orders set status = 'consegnato' where id = '11600000-0000-0000-0000-000000000009'$$, 'delivered');
select throws_ok($$update housekeeping_supplier_orders set status = 'catalogato' where id = '11600000-0000-0000-0000-000000000009'$$, 'P0001', 'order_item_required', 'cataloguing needs an item');
select lives_ok($$update housekeeping_supplier_orders set status = 'catalogato', item_id = '11600000-0000-0000-0000-000000000005' where id = '11600000-0000-0000-0000-000000000009'$$, 'catalogued');
select is((select stock_quantity from housekeeping_inventory_items where name = 'Towels' and property_id = '11600000-0000-0000-0000-000000000002'), 10, 'cataloguing leaves stock alone');
select throws_ok($$update housekeeping_supplier_orders set status = 'immagazzinato' where id = '11600000-0000-0000-0000-000000000009'$$, '23514', null, 'storing needs a location');
select throws_ok($$update housekeeping_supplier_orders set status = 'immagazzinato', storage_location_id = '11600000-0000-0000-0000-000000000008' where id = '11600000-0000-0000-0000-000000000009'$$, '23503', null, 'another property''s location is refused');
select lives_ok($$update housekeeping_supplier_orders set status = 'immagazzinato', storage_location_id = '11600000-0000-0000-0000-000000000007', storage_detail = 'Shelf B' where id = '11600000-0000-0000-0000-000000000009'$$, 'stored');
select is((select stock_quantity from housekeeping_inventory_items where id = '11600000-0000-0000-0000-000000000005'), 15, 'storing adds to stock');
update housekeeping_supplier_orders set status = 'immagazzinato', storage_detail = 'Shelf C' where id = '11600000-0000-0000-0000-000000000009';
select is((select stock_quantity from housekeeping_inventory_items where id = '11600000-0000-0000-0000-000000000005'), 15, 'moving or storing twice does not add again');
update housekeeping_supplier_orders set quantity = 3 where id = '11600000-0000-0000-0000-000000000009';
select is((select stock_quantity from housekeeping_inventory_items where id = '11600000-0000-0000-0000-000000000005'), 13, 'correcting the quantity corrects stock');
update housekeeping_supplier_orders set item_id = '11600000-0000-0000-0000-000000000006' where id = '11600000-0000-0000-0000-000000000009';
select is((select array_agg(stock_quantity order by name) from housekeeping_inventory_items where property_id = '11600000-0000-0000-0000-000000000002'), array[3, 10], 'correcting the item moves stock');
select throws_ok($$delete from housekeeping_storage_locations where id = '11600000-0000-0000-0000-000000000007'$$, '23503', null, 'a location holding goods cannot be deleted');
update housekeeping_inventory_items set stock_quantity = 1 where id = '11600000-0000-0000-0000-000000000006';
update housekeeping_supplier_orders set status = 'catalogato', storage_location_id = null, storage_detail = '' where id = '11600000-0000-0000-0000-000000000009';
select is((select stock_quantity from housekeeping_inventory_items where id = '11600000-0000-0000-0000-000000000006'), 0, 'reverting never goes below zero');
select throws_ok($$insert into housekeeping_storage_locations(property_id, name) values ('11600000-0000-0000-0000-000000000002', ' basement ')$$, '23505', null, 'location names are unique per property');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'housekeeping_storage_locations'), 'locations are on realtime');

insert into auth.users(id) values ('11600000-0000-0000-0000-000000000010');
set local role authenticated;
set local request.jwt.claim.sub = '11600000-0000-0000-0000-000000000010';
select is((select count(*) from housekeeping_storage_locations), 0::bigint, 'an outsider sees no locations');
select throws_ok($$insert into housekeeping_storage_locations(property_id, name) values ('11600000-0000-0000-0000-000000000002', 'Attic')$$, '42501', null, 'an outsider cannot add one');

select * from finish();
rollback;
