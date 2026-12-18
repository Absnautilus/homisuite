-- Widens a few manager-only edit paths the Ordini/Manutenzione/Pulizia
-- camera UIs need: a contact email for suppliers, and full post-creation
-- edit of a supplier order and a room task (previously limited to just
-- advancing their status/assignment). housekeeping_maintenance_tickets'
-- grant already covers every editable field, so it needs no change here.

alter table housekeeping_suppliers add column email text;

grant update (email) on table housekeeping_suppliers to authenticated;

-- The order line was deliberately immutable beyond status/total/note when
-- first built; a manager now needs to fix a wrong quantity, description or
-- supplier after the fact too.
grant update (quantity, item_description, supplier_id, item_id) on table housekeeping_supplier_orders to authenticated;

-- room_number was already reachable by a manager at the trigger level
-- (housekeeping_room_tasks_guard_staff_columns returns early for
-- has_permission(...,'housekeeping.manage')) but never granted at the
-- column level, so an edit modal couldn't change it.
grant update (room_number) on table housekeeping_room_tasks to authenticated;
