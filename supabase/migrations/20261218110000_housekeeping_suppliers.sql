-- Housekeeping — Ordini e fornitori section: inventory items with reorder
-- thresholds, supplier directory and purchase orders. A new, dedicated
-- schema -- not a reuse of service_partners (its `kind` check constraint
-- only allows restaurant/experience_operator/taxi_company/spa/other, and
-- it's structurally coupled to service_partner_terms' booking/commission
-- columns, which don't fit procurement; see the original design note).
--
-- Unlike Pulizia camera/Manutenzione, nothing here is staff-writable:
-- the mockup shows no cameriera/facchino action on stock, orders or the
-- supplier directory, so RLS is plain has_permission() on both sides --
-- no housekeeping_staff_property_access path, no column-guard trigger.

begin;

create table housekeeping_suppliers (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  category text check (category is null or char_length(btrim(category)) between 1 and 80),
  contact_name text check (contact_name is null or char_length(btrim(contact_name)) between 1 and 160),
  phone text check (phone is null or char_length(btrim(phone)) between 1 and 40),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_suppliers_property_id_id_key unique (property_id, id)
);

create index housekeeping_suppliers_property_idx on housekeeping_suppliers(property_id, name);

create trigger housekeeping_suppliers_set_updated_at
  before update on housekeeping_suppliers
  for each row execute function set_updated_at();

create table housekeeping_inventory_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  category text check (category is null or char_length(btrim(category)) between 1 and 80),
  stock_quantity int not null default 0 check (stock_quantity >= 0),
  reorder_threshold int not null default 0 check (reorder_threshold >= 0),
  preferred_supplier_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_inventory_items_property_id_id_key unique (property_id, id),
  constraint housekeeping_inventory_items_supplier_fkey
    foreign key (property_id, preferred_supplier_id)
    references housekeeping_suppliers(property_id, id) on delete set null
);

create index housekeeping_inventory_items_property_idx on housekeeping_inventory_items(property_id, name);
-- Drives the Scorte tab's "sotto scorta" count/filter without a client-side
-- full scan.
create index housekeeping_inventory_items_low_stock_idx
  on housekeeping_inventory_items(property_id) where stock_quantity <= reorder_threshold;

create trigger housekeeping_inventory_items_set_updated_at
  before update on housekeeping_inventory_items
  for each row execute function set_updated_at();

create table housekeeping_supplier_orders (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  supplier_id uuid not null,
  -- Nullable: an order can be placed for something not (yet) catalogued as
  -- an inventory item. item_description is always shown (denormalized),
  -- so the order's own record stays readable even if the item is later
  -- renamed or deleted.
  item_id uuid,
  item_description text not null check (char_length(btrim(item_description)) between 1 and 200),
  quantity int not null default 1 check (quantity > 0),
  status text not null default 'richiesto' check (status in ('richiesto', 'ordinato', 'ricevuto')),
  order_date date not null default current_date,
  total_amount numeric(10, 2) check (total_amount is null or total_amount >= 0),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_supplier_orders_supplier_fkey
    foreign key (property_id, supplier_id)
    references housekeeping_suppliers(property_id, id),
  constraint housekeeping_supplier_orders_item_fkey
    foreign key (property_id, item_id)
    references housekeeping_inventory_items(property_id, id) on delete set null
);

create index housekeeping_supplier_orders_property_idx
  on housekeeping_supplier_orders(property_id, order_date desc);

create trigger housekeeping_supplier_orders_set_updated_at
  before update on housekeeping_supplier_orders
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS -- manager/reception only, both sides; no staff path (see header)
-- ---------------------------------------------------------------------------
alter table housekeeping_suppliers enable row level security;
alter table housekeeping_inventory_items enable row level security;
alter table housekeeping_supplier_orders enable row level security;

create policy housekeeping_suppliers_select on housekeeping_suppliers for select to authenticated
  using (has_permission(property_id, 'housekeeping.view'));
create policy housekeeping_suppliers_insert on housekeeping_suppliers for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_suppliers_update on housekeeping_suppliers for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_suppliers_delete on housekeeping_suppliers for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

create policy housekeeping_inventory_items_select on housekeeping_inventory_items for select to authenticated
  using (has_permission(property_id, 'housekeeping.view'));
create policy housekeeping_inventory_items_insert on housekeeping_inventory_items for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_inventory_items_update on housekeeping_inventory_items for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_inventory_items_delete on housekeeping_inventory_items for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

create policy housekeeping_supplier_orders_select on housekeeping_supplier_orders for select to authenticated
  using (has_permission(property_id, 'housekeeping.view'));
create policy housekeeping_supplier_orders_insert on housekeeping_supplier_orders for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_supplier_orders_update on housekeeping_supplier_orders for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_supplier_orders_delete on housekeeping_supplier_orders for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on table
  housekeeping_suppliers, housekeeping_inventory_items, housekeeping_supplier_orders
from public, anon, authenticated;

grant select on table
  housekeeping_suppliers, housekeeping_inventory_items, housekeeping_supplier_orders
to authenticated;

grant insert (property_id, name, category, contact_name, phone, active) on table housekeeping_suppliers to authenticated;
grant update (name, category, contact_name, phone, active) on table housekeeping_suppliers to authenticated;
grant delete on table housekeeping_suppliers to authenticated;

grant insert (property_id, name, category, stock_quantity, reorder_threshold, preferred_supplier_id) on table housekeeping_inventory_items to authenticated;
grant update (name, category, stock_quantity, reorder_threshold, preferred_supplier_id) on table housekeeping_inventory_items to authenticated;
grant delete on table housekeeping_inventory_items to authenticated;

grant insert (property_id, supplier_id, item_id, item_description, quantity, order_date, total_amount, note) on table housekeeping_supplier_orders to authenticated;
grant update (status, total_amount, note) on table housekeeping_supplier_orders to authenticated;
grant delete on table housekeeping_supplier_orders to authenticated;

alter publication supabase_realtime add table
  housekeeping_suppliers, housekeeping_inventory_items, housekeeping_supplier_orders;

comment on table housekeeping_inventory_items is
  'Stock items with a reorder threshold ("Scorte"). stock_quantity <= reorder_threshold is the "sotto scorta" signal the UI and the low-stock index key off.';
comment on table housekeeping_supplier_orders is
  'One row per order line (mockup shows exactly one item per order, not a multi-line PO) -- item_description is denormalized so the order stays readable if the catalogued item is later renamed or removed.';

commit;
