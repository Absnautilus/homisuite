-- Fase 4 follow-up, per explicit user feedback on the live Specials module:
-- "deve avere anche data e orario" + "vicino al numero di camera deve
-- esserci anche il numero di prenotazione". This revises
-- 20261207130000_specials_module's own original call ("no
-- reservation_date/reservation_time -- it's an immediate room-service-style
-- request") -- the user's own further use of the module shows a special
-- order (flowers for an anniversary dinner, a cake for a specific evening)
-- is routinely scheduled ahead, not always "now". Both new date/time
-- columns are nullable: null means "as soon as possible", matching every
-- order that predates this migration and keeping the immediate-request
-- case a staff member doesn't need to fill in.
--
-- booking_number mirrors transfer_requests.booking_number exactly (plain
-- nullable text, no format check) -- reception's own reference number,
-- next to room_number, for a staff-entered phone/in-person order where the
-- guest isn't necessarily looked up by room alone.
begin;

alter table special_orders
  add column booking_number text,
  add column requested_date date,
  add column requested_time time;

commit;
