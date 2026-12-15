-- Follow-up to 20261214170000: that migration replaced
-- hotels.primary_taxi_company_id with service_partner_terms.active, but
-- didn't carry forward any hotel's existing single assignment -- a hotel
-- that had one would otherwise silently show zero active companies after
-- the change. Backfills an active=true terms row (creating one if the
-- hotel never saved commission terms for that company) for every hotel
-- that had a primary_taxi_company_id set.
begin;

insert into service_partner_terms (service_partner_id, hotel_id, active)
select primary_taxi_company_id, id, true
from hotels
where primary_taxi_company_id is not null
on conflict (service_partner_id, hotel_id) do update set active = true;

commit;
