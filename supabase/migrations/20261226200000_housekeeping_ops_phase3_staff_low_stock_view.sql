begin;

-- housekeeping-ops UX proposal, phase 3: housekeeping_inventory_items is
-- today 100% manager-only, read and write (no staff-scoped RLS row at
-- all). Daily consumption a cameriera notices mid-shift (soap, towels) has
-- nowhere to surface before the manager's own reorder-threshold notice
-- (separate backlog item) catches it. This adds read-only visibility only
-- -- staff still can never write stock_quantity, same "segnalazione, non
-- modifica diretta" rule phase 2's maintenance report already set.
create policy housekeeping_inventory_items_staff_select on housekeeping_inventory_items
  for select to authenticated
  using (housekeeping_staff_property_access(property_id));

commit;
