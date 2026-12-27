-- The escalation_reason/escalated_at columns added in
-- 20261227120000_housekeeping_ops_maintenance_escalation.sql only picked up
-- INSERT+SELECT column grants (same base GRANT the table's other columns
-- have), never UPDATE -- so escalateMaintenanceTicket's own status update
-- (which also sets these two columns) was rejected with "permission denied
-- for table housekeeping_maintenance_tickets" even though RLS allowed it.
grant update (escalation_reason, escalated_at) on public.housekeeping_maintenance_tickets to authenticated;
