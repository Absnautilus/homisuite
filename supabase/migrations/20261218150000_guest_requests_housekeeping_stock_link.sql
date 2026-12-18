-- Links a Room Request request_type (e.g. "Kit spazzolini") to the
-- Housekeeping inventory item it consumes one of, and decrements that
-- item's stock_quantity when a linked request is completed. Separate from
-- request_types.available_quantity, which already exists for a different
-- concept (loanable items like irons/hairdryers that get returned, see
-- 20260827120500/20260827121500) -- a toothbrush kit is consumed, never
-- returned.
--
-- No FK on housekeeping_inventory_item_id: request_types lives in
-- hotel_id-space, housekeeping_inventory_items in property_id-space, same
-- "no FK, no tenant-validation trigger" reasoning as
-- housekeeping_maintenance_tickets.origin_guest_request_id -- the admin UI
-- only offers items from the correctly-bridged property, and the trigger
-- below double-checks that bridge itself before writing, so a
-- mismatched/dangling id just never decrements anything rather than
-- touching another property's stock.

begin;

alter table request_types add column housekeeping_inventory_item_id uuid;

comment on column request_types.housekeeping_inventory_item_id is
  'Optional Housekeeping inventory item this request type consumes one of (e.g. "Kit spazzolini" -> the matching stock item). Decremented by guest_requests_decrement_housekeeping_stock() when a linked request completes.';

create function guest_requests_decrement_housekeeping_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_item_id uuid;
  v_item_property_id uuid;
  v_request_hotel_id uuid;
  v_quantity int;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    select rt.housekeeping_inventory_item_id into v_item_id
    from request_types rt
    where rt.id = new.request_type_id;

    if v_item_id is not null then
      select i.property_id into v_item_property_id
      from housekeeping_inventory_items i
      where i.id = v_item_id;

      select lm.platform_property_id into v_request_hotel_id
      from legacy_property_mapping lm
      where lm.legacy_hotel_id = new.hotel_id;

      if v_item_property_id is not null and v_item_property_id = v_request_hotel_id then
        v_quantity := greatest(coalesce(new.quantity, 1), 1);
        update housekeeping_inventory_items
        set stock_quantity = greatest(stock_quantity - v_quantity, 0)
        where id = v_item_id;
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function guest_requests_decrement_housekeeping_stock() from public, anon, authenticated;

create trigger guest_requests_decrement_housekeeping_stock
  after update on guest_requests
  for each row execute function guest_requests_decrement_housekeeping_stock();

commit;
