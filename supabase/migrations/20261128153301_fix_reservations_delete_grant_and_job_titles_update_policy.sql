-- Two schema inconsistencies found by the same RLS/grants audit that
-- surfaced the smart_inbox_*/staff_profiles write-grant gaps, neither
-- currently reachable by any client code (grepped for direct callers
-- before writing this), but each a landmine for the first feature that
-- exercises it:

-- reservations_front_desk_write is `FOR ALL`, so RLS already allows
-- DELETE -- the table-level GRANT just never included it, unlike every
-- other command that policy covers.
grant delete on table public.reservations to authenticated;

-- The inverse gap: the GRANT for UPDATE was already present, but no RLS
-- policy covers it, so RLS would reject every row regardless. Mirrors
-- this table's own INSERT/DELETE policies and shift_unit_members_update's
-- shape (the closest sibling junction table), rather than the broader
-- platform_operational_action_allowed(...) OR-clause used by
-- shift_planning_units_update/shift_codes_update -- that escape hatch is
-- for tables a platform-admin operational view edits directly, which
-- job-title assignment isn't.
create policy shift_unit_job_titles_update on public.shift_unit_job_titles
  for update to authenticated
  using (has_permission(property_id, 'shifts.manage'::text))
  with check (has_permission(property_id, 'shifts.manage'::text));
