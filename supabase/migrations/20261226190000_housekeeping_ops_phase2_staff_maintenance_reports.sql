begin;

-- housekeeping-ops UX proposal, phase 2: ticket creation is staff-admin-only
-- today (housekeeping_maintenance_tickets_insert requires
-- housekeeping.manage). A cameriera who notices a problem while cleaning
-- can only ever claim/resolve a ticket someone else already created, never
-- report one herself -- today she tells the manager by voice, who
-- transcribes it. This adds a narrow staff-scoped insert path, same
-- principle guest_requests_staff_insert already uses (scope by hotel/
-- property only, trust the one app that calls it for the rest), not a new
-- security model.

alter table housekeeping_maintenance_tickets add column origin_room_task_id uuid;

create policy housekeeping_maintenance_tickets_staff_insert on housekeeping_maintenance_tickets
  for insert to authenticated
  with check (housekeeping_staff_property_access(property_id));

commit;
