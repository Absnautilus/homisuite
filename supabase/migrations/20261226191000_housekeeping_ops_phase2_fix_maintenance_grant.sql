begin;

-- Follow-up to the phase-2 migration: the new staff INSERT policy alone
-- isn't enough -- authenticated had SELECT/DELETE granted on this table
-- but never INSERT, so the first staff-submitted report failed with a
-- plain "permission denied" before RLS was even consulted. Same class of
-- bug as the guests-table GRANT miss earlier in this project.
grant insert on housekeeping_maintenance_tickets to authenticated;

commit;
