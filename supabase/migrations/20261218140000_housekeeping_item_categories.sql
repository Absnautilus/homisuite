-- Replaces housekeeping_inventory_items' free-text `category` with a
-- managed entity (create/rename/reorder/delete), same reasoning as
-- Specials' special_categories: a manager typing "Detersivi" one day and
-- "detersivi" the next fragments the Scorte view and any future reporting
-- by category. Manager/reception-only, same as the rest of Ordini e
-- fornitori -- no staff dual-path.

begin;

create table housekeeping_item_categories (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_item_categories_property_id_id_key unique (property_id, id)
);

create index housekeeping_item_categories_property_idx on housekeeping_item_categories(property_id, sort_order);

create trigger housekeeping_item_categories_set_updated_at
  before update on housekeeping_item_categories
  for each row execute function set_updated_at();

alter table housekeeping_inventory_items add column category_id uuid;

-- Backfill: one category row per distinct (property_id, category) pair
-- already in use, then point existing items at it -- no existing data is
-- silently dropped.
insert into housekeeping_item_categories (property_id, name)
select distinct property_id, btrim(category)
from housekeeping_inventory_items
where category is not null and btrim(category) <> '';

update housekeeping_inventory_items i
set category_id = c.id
from housekeeping_item_categories c
where c.property_id = i.property_id
  and c.name = btrim(i.category)
  and i.category is not null and btrim(i.category) <> '';

alter table housekeeping_inventory_items
  add constraint housekeeping_inventory_items_category_fkey
  foreign key (property_id, category_id)
  references housekeeping_item_categories(property_id, id) on delete set null;

alter table housekeeping_inventory_items drop column category;

alter table housekeeping_item_categories enable row level security;

create policy housekeeping_item_categories_select on housekeeping_item_categories for select to authenticated
  using (has_permission(property_id, 'housekeeping.view'));
create policy housekeeping_item_categories_insert on housekeeping_item_categories for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_item_categories_update on housekeeping_item_categories for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_item_categories_delete on housekeeping_item_categories for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

revoke all on table housekeeping_item_categories from public, anon, authenticated;
grant select on table housekeeping_item_categories to authenticated;
grant insert (property_id, name, sort_order) on table housekeeping_item_categories to authenticated;
grant update (name, sort_order) on table housekeeping_item_categories to authenticated;
grant delete on table housekeeping_item_categories to authenticated;

grant insert (category_id) on table housekeeping_inventory_items to authenticated;
grant update (category_id) on table housekeeping_inventory_items to authenticated;

alter publication supabase_realtime add table housekeeping_item_categories;

commit;
