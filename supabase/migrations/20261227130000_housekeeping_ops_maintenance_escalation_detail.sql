-- The two canned escalation_reason categories (azienda_esterna/componentistica)
-- say WHY in general terms but not WHAT exactly is wrong or WHAT happens
-- next -- a manager reviewing the ticket in app.homisuite had no way to
-- know the exact problem or the next concrete step without separately
-- asking the manutentore. Both are now mandatory (enforced client-side) at
-- the moment of escalating, not an optional note filled in later.
begin;

alter table housekeeping_maintenance_tickets add column if not exists escalation_detail text;
alter table housekeeping_maintenance_tickets add constraint housekeeping_maintenance_tickets_escalation_detail_check
  check (escalation_detail is null or char_length(btrim(escalation_detail)) between 1 and 500);

alter table housekeeping_maintenance_tickets add column if not exists escalation_next_step text;
alter table housekeeping_maintenance_tickets add constraint housekeeping_maintenance_tickets_escalation_next_step_check
  check (escalation_next_step is null or char_length(btrim(escalation_next_step)) between 1 and 500);

-- Same grant-fix lesson as 20261227122000: a newly added column only
-- inherits SELECT (granted at table level), never UPDATE, which is listed
-- per-column -- so these go in alongside the columns this time.
grant update (escalation_detail, escalation_next_step) on public.housekeeping_maintenance_tickets to authenticated;

commit;
