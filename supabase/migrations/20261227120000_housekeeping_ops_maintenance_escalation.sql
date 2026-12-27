-- Maintenance ticket escalation: the manutentore can hit a point where the
-- ticket can't move forward without someone else acting first -- an
-- external company is needed, or parts need ordering. 'scalato' sits
-- alongside 'in_corso' (not instead of it): a ticket can still be marked
-- 'risolto' straight from 'scalato' once whatever it was waiting on
-- arrives, so this never blocks the normal resolve path.
begin;

alter table housekeeping_maintenance_tickets drop constraint housekeeping_maintenance_tickets_status_check;
alter table housekeeping_maintenance_tickets add constraint housekeeping_maintenance_tickets_status_check
  check (status = any (array['segnalato', 'in_corso', 'scalato', 'risolto']));

alter table housekeeping_maintenance_tickets add column if not exists escalation_reason text;
alter table housekeeping_maintenance_tickets add constraint housekeeping_maintenance_tickets_escalation_reason_check
  check (escalation_reason is null or escalation_reason = any (array['azienda_esterna', 'componentistica']));
alter table housekeeping_maintenance_tickets add column if not exists escalated_at timestamptz;

commit;
