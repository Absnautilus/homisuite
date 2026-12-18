-- Lets Room Request's admin (modules/housekeeping/src/staff/admin) list
-- Housekeeping inventory items to link a request type to, without needing
-- 'housekeeping.view' itself -- same bridge-RPC pattern as
-- guest_requests_property_job_titles/housekeeping_maintenance_origin_candidates:
-- reaching this admin screen at all is the real gate, enforced by the app,
-- not by this specific read.
create function housekeeping_inventory_items_for_hotel(p_hotel_id uuid)
returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select i.id, i.name
  from housekeeping_inventory_items i
  join legacy_property_mapping lm on lm.platform_property_id = i.property_id
  where lm.legacy_hotel_id = p_hotel_id
  order by i.name;
$$;

revoke all on function housekeeping_inventory_items_for_hotel(uuid) from public, anon;
grant execute on function housekeeping_inventory_items_for_hotel(uuid) to authenticated;
