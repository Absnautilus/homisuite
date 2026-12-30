begin;

-- The Google Places lookup behind "Importa da Google Maps" already fetches
-- each place's lat/lng (used internally for the walking-distance calc) but
-- never returns or stores it -- adding these lets the catalog plot
-- restaurants on a map instead of needing to re-geocode anything.
alter table restaurants add column latitude numeric(9, 6);
alter table restaurants add column longitude numeric(9, 6);

-- Matches every other column's own grant set on this table (select/insert/
-- update, granted per-column rather than at the table level).
grant select (latitude, longitude) on restaurants to authenticated;
grant insert (latitude, longitude) on restaurants to authenticated;
grant update (latitude, longitude) on restaurants to authenticated;

commit;
