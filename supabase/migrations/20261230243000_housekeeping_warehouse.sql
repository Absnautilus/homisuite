-- Ordini e fornitori: warehouse flow. An order used to stop at 'ricevuto',
-- with no trace of where the goods ended up and no effect on stock. It now
-- runs richiesto -> ordinato -> consegnato -> catalogato -> immagazzinato:
--   consegnato     goods are at the property (the old 'ricevuto')
--   catalogato     linked to an inventory item
--   immagazzinato  put away in a known storage location; the quantity
--                  enters that item's stock
--
-- Deploy this before the web app that uses it: the new app writes statuses
-- the old check constraint rejects.

begin;

create table housekeeping_storage_locations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_storage_locations_property_id_id_key unique (property_id, id)
);

create unique index housekeeping_storage_locations_name_key
  on housekeeping_storage_locations(property_id, lower(btrim(name)));

create trigger housekeeping_storage_locations_set_updated_at
  before update on housekeeping_storage_locations
  for each row execute function set_updated_at();

alter table housekeeping_storage_locations enable row level security;

create policy housekeeping_storage_locations_select on housekeeping_storage_locations for select to authenticated
  using (has_permission(property_id, 'housekeeping.view'));
create policy housekeeping_storage_locations_insert on housekeeping_storage_locations for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_storage_locations_update on housekeeping_storage_locations for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_storage_locations_delete on housekeeping_storage_locations for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

revoke all on table housekeeping_storage_locations from public, anon, authenticated;
grant select, delete on table housekeeping_storage_locations to authenticated;
-- id is insertable so that undoing a delete restores the same row.
grant insert (id, property_id, name) on table housekeeping_storage_locations to authenticated;
grant update (name) on table housekeeping_storage_locations to authenticated;

alter table housekeeping_supplier_orders
  drop constraint housekeeping_supplier_orders_status_check;
update housekeeping_supplier_orders set status = 'consegnato' where status = 'ricevuto';

alter table housekeeping_supplier_orders
  add column storage_location_id uuid,
  add column storage_detail text not null default '' check (char_length(storage_detail) <= 200),
  add constraint housekeeping_supplier_orders_status_check
    check (status in ('richiesto', 'ordinato', 'consegnato', 'catalogato', 'immagazzinato')),
  -- A stored order always says where it is, and only a stored order does.
  add constraint housekeeping_supplier_orders_storage_check
    check ((status = 'immagazzinato') = (storage_location_id is not null)),
  -- No "on delete set null": a location holding goods can't be deleted.
  add constraint housekeeping_supplier_orders_storage_location_fkey
    foreign key (property_id, storage_location_id)
    references housekeeping_storage_locations(property_id, id);

create index housekeeping_supplier_orders_storage_location_idx
  on housekeeping_supplier_orders(property_id, storage_location_id)
  where storage_location_id is not null;

grant update (storage_location_id, storage_detail) on table housekeeping_supplier_orders to authenticated;
-- Lets an undo put a deleted order back exactly as it was, attachments
-- included (they point at the order id).
grant insert (id, status, storage_location_id, storage_detail) on table housekeeping_supplier_orders to authenticated;

-- Keeps stock in step with stored orders, in the same transaction as the
-- status change. Security invoker on purpose: whoever may update an order
-- (housekeeping.manage) may already update stock. Updates only: deleting
-- an order record doesn't make the goods disappear, so neither the delete
-- nor the insert that undoes it touches stock.
create function housekeeping_supplier_orders_apply_stock() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status
     and new.status in ('catalogato', 'immagazzinato')
     and new.item_id is null then
    raise exception 'order_item_required' using errcode = 'P0001';
  end if;

  if old.status = 'immagazzinato' and new.status = 'immagazzinato'
     and old.item_id is not distinct from new.item_id then
    if new.quantity <> old.quantity then
      update housekeeping_inventory_items
      set stock_quantity = greatest(stock_quantity + new.quantity - old.quantity, 0)
      where id = new.item_id;
    end if;
    return null;
  end if;

  -- Clamped: part of the goods may have been used up in the meantime.
  if old.status = 'immagazzinato' then
    update housekeeping_inventory_items
    set stock_quantity = greatest(stock_quantity - old.quantity, 0)
    where id = old.item_id;
  end if;
  if new.status = 'immagazzinato' then
    update housekeeping_inventory_items
    set stock_quantity = stock_quantity + new.quantity
    where id = new.item_id;
  end if;
  return null;
end;
$$;

revoke all on function housekeeping_supplier_orders_apply_stock() from public, anon, authenticated;

create trigger housekeeping_supplier_orders_apply_stock
  after update of status, item_id, quantity on housekeeping_supplier_orders
  for each row execute function housekeeping_supplier_orders_apply_stock();

alter publication supabase_realtime add table housekeeping_storage_locations;

comment on table housekeeping_storage_locations is
  'Where goods are kept ("Magazzino piano -1", "Office 2° piano"). Every immagazzinato supplier order points at one; storage_detail narrows it down (shelf, cupboard).';

commit;
