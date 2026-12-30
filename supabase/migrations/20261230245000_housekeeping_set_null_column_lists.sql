-- These composite foreign keys used a bare `on delete set null`, which
-- nulls every referencing column, property_id included. property_id is NOT
-- NULL, so deleting a category, supplier or item still in use failed with
-- a not-null violation instead of just clearing the link. The column list
-- (Postgres 15+) limits the action to the optional reference.

begin;

alter table housekeeping_inventory_items
  drop constraint housekeeping_inventory_items_category_fkey,
  drop constraint housekeeping_inventory_items_supplier_fkey,
  add constraint housekeeping_inventory_items_category_fkey
    foreign key (property_id, category_id)
    references housekeeping_item_categories(property_id, id)
    on delete set null (category_id),
  add constraint housekeeping_inventory_items_supplier_fkey
    foreign key (property_id, preferred_supplier_id)
    references housekeeping_suppliers(property_id, id)
    on delete set null (preferred_supplier_id);

alter table housekeeping_supplier_orders
  drop constraint housekeeping_supplier_orders_item_fkey,
  add constraint housekeeping_supplier_orders_item_fkey
    foreign key (property_id, item_id)
    references housekeeping_inventory_items(property_id, id)
    on delete set null (item_id);

commit;
