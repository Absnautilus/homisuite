-- Reception R3 follow-up: reshape Consegne di turno into a Google-Keep-style
-- checklist per the user's own design review (mockup approved 2026-12-30).
--
-- Two schema changes, both additive:
--   * 'general' joins the department enum -- a reparto-like value whose
--     entries the frontend pins at the top of every section (shown to
--     every department), not a real department of its own. Nothing else
--     about department's shape changes (still the UI's grouping key, no
--     new permission/RLS scoping by department -- reception.view/.manage
--     already governs the whole board regardless of department).
--   * sort_order: manual drag-to-reorder within a section needs a
--     persisted position; a plain integer re-numbered on every reorder
--     (the frontend writes the whole affected section's new 0..n-1 order
--     in one batch) is simplest and plenty robust at this table's size.
-- entry_type/priority/title/body/room_number etc. are unchanged -- the new
-- UI keeps all of them, just authors most through a single quick-add field
-- instead of a multi-field form.
--
-- Table is empty in production (confirmed via count(*) before writing
-- this), so no backfill is needed for the new column or the widened check.

begin;

alter table handover_entries drop constraint handover_entries_department_check;
alter table handover_entries add constraint handover_entries_department_check
  check (department in ('general', 'reception', 'housekeeping', 'maintenance', 'porter'));

alter table handover_entries add column sort_order integer not null default 0;

grant update (
  shift_period, department, entry_type, priority, title, body, room_number,
  stay_id, request_id, due_at, status, resolved_by, resolved_at, sort_order
) on handover_entries to authenticated;

commit;
