-- "Dove si trova" on the inventory item itself. Until now a position could
-- only be derived from a stored supplier order, so stock that didn't arrive
-- through one had none. When unset, the UI falls back to the latest stored
-- order's position.
--
-- Deploy this before the web app that uses it.

begin;

alter table housekeeping_inventory_items
  add column storage_location_id uuid,
  add column storage_detail text not null default '' check (char_length(storage_detail) <= 200),
  -- No "on delete set null", same as housekeeping_supplier_orders: a
  -- location holding goods can't be deleted.
  add constraint housekeeping_inventory_items_storage_location_fkey
    foreign key (property_id, storage_location_id)
    references housekeeping_storage_locations(property_id, id);

create index housekeeping_inventory_items_storage_location_idx
  on housekeeping_inventory_items(property_id, storage_location_id)
  where storage_location_id is not null;

grant insert (storage_location_id, storage_detail) on table housekeeping_inventory_items to authenticated;
grant update (storage_location_id, storage_detail) on table housekeeping_inventory_items to authenticated;

commit;
