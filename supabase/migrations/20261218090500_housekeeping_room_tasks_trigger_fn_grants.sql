-- housekeeping_room_tasks_validate_staff_refs/guard_staff_columns are
-- trigger functions only, never meant to be called directly as RPCs. The
-- advisor flagged them as callable via /rest/v1/rpc/... (not revoked in
-- 20261218090000_housekeeping_ops_module.sql, unlike every other
-- SECURITY DEFINER helper added there) -- close that off, matching
-- Smart Inbox's own stamp-trigger functions.
begin;

revoke all on function housekeeping_room_tasks_validate_staff_refs() from public, anon, authenticated;
revoke all on function housekeeping_room_tasks_guard_staff_columns() from public, anon, authenticated;

commit;
