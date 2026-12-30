-- 20261230245000_housekeeping_set_null_column_lists: deleting a category,
-- supplier or inventory item that is still referenced clears only the
-- reference and keeps the referencing row, property_id included. Runs the
-- deletes as a property_admin, the way the Ordini e fornitori UI does.
begin;
create extension if not exists pgtap;
select plan(10);

insert into organizations (id, name, slug) values
  ('00000117-0000-0000-0000-000000000001', 'Org 117', 'org-117');
insert into properties (id, organization_id, name, slug) values
  ('00000117-0000-0000-0000-0000000000f1', '00000117-0000-0000-0000-000000000001', 'Property 117', 'property-117');
insert into property_modules (property_id, module_id, enabled)
select '00000117-0000-0000-0000-0000000000f1', id, true from modules where slug = 'housekeeping'
on conflict (property_id, module_id) do update set enabled = true;

insert into auth.users (id) values ('00000117-0000-0000-0000-000000000a01');
insert into profiles (id, full_name) values ('00000117-0000-0000-0000-000000000a01', 'Admin 117');
insert into memberships (profile_id, property_id, role_id, status)
select '00000117-0000-0000-0000-000000000a01', '00000117-0000-0000-0000-0000000000f1', id, 'active'
from roles where slug = 'property_admin';

insert into housekeeping_item_categories (id, property_id, name) values
  ('00000117-0000-0000-0000-00000000ca01', '00000117-0000-0000-0000-0000000000f1', 'Detersivi');
-- One supplier is only a preferred supplier; the other has the order,
-- whose supplier_id is required and rightly blocks deletion.
insert into housekeeping_suppliers (id, property_id, name) values
  ('00000117-0000-0000-0000-00000000fa01', '00000117-0000-0000-0000-0000000000f1', 'Preferred'),
  ('00000117-0000-0000-0000-00000000fa02', '00000117-0000-0000-0000-0000000000f1', 'Ordered from');
insert into housekeeping_inventory_items (id, property_id, name, category_id, preferred_supplier_id) values
  ('00000117-0000-0000-0000-00000000e001', '00000117-0000-0000-0000-0000000000f1', 'Sapone',
   '00000117-0000-0000-0000-00000000ca01', '00000117-0000-0000-0000-00000000fa01');
insert into housekeeping_supplier_orders (id, property_id, supplier_id, item_id, item_description) values
  ('00000117-0000-0000-0000-00000000d001', '00000117-0000-0000-0000-0000000000f1',
   '00000117-0000-0000-0000-00000000fa02', '00000117-0000-0000-0000-00000000e001', 'Sapone');

set local role authenticated;
set local request.jwt.claim.sub = '00000117-0000-0000-0000-000000000a01';

select lives_ok(
  $$ delete from housekeeping_item_categories where id = '00000117-0000-0000-0000-00000000ca01' $$,
  'a category in use can be deleted'
);
select is_empty(
  $$ select 1 from housekeeping_item_categories where id = '00000117-0000-0000-0000-00000000ca01' $$,
  'the category is gone'
);
select results_eq(
  $$ select property_id, category_id, preferred_supplier_id from housekeeping_inventory_items
     where id = '00000117-0000-0000-0000-00000000e001' $$,
  $$ values ('00000117-0000-0000-0000-0000000000f1'::uuid, null::uuid, '00000117-0000-0000-0000-00000000fa01'::uuid) $$,
  'the item stays in its property, without a category and with its supplier'
);

select lives_ok(
  $$ delete from housekeeping_suppliers where id = '00000117-0000-0000-0000-00000000fa01' $$,
  'a preferred supplier can be deleted'
);
select is_empty(
  $$ select 1 from housekeeping_suppliers where id = '00000117-0000-0000-0000-00000000fa01' $$,
  'the supplier is gone'
);
select results_eq(
  $$ select property_id, preferred_supplier_id from housekeeping_inventory_items
     where id = '00000117-0000-0000-0000-00000000e001' $$,
  $$ values ('00000117-0000-0000-0000-0000000000f1'::uuid, null::uuid) $$,
  'the item stays in its property, without a preferred supplier'
);

select lives_ok(
  $$ delete from housekeeping_inventory_items where id = '00000117-0000-0000-0000-00000000e001' $$,
  'an item with orders can be deleted'
);
select is_empty(
  $$ select 1 from housekeeping_inventory_items where id = '00000117-0000-0000-0000-00000000e001' $$,
  'the item is gone'
);
select results_eq(
  $$ select property_id, item_id, item_description from housekeeping_supplier_orders
     where id = '00000117-0000-0000-0000-00000000d001' $$,
  $$ values ('00000117-0000-0000-0000-0000000000f1'::uuid, null::uuid, 'Sapone'::text) $$,
  'the order stays in its property and keeps its description'
);

reset role;

-- Guards against the same mistake in any other table. An empty
-- confdelsetcols means the action nulls every referencing column.
select is_empty(
  $$ select c.conrelid::regclass::text, c.conname::text
     from pg_constraint c
     join pg_attribute a on a.attrelid = c.conrelid
       and a.attnum = any (coalesce(nullif(c.confdelsetcols, '{}'), c.conkey))
     where c.contype = 'f' and c.confdeltype = 'n' and a.attnotnull
       and c.connamespace = 'public'::regnamespace $$,
  'no "on delete set null" in public targets a NOT NULL column'
);

select * from finish();
rollback;
