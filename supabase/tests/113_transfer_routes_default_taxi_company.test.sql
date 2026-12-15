-- 20261215090000_transfer_routes_default_taxi_company (Fase 5 -- Homisuite
-- Roadmap, "Transfer", follow-up to 20261214203500's multi-taxi-company
-- model): transfer_routes.default_taxi_company_id lets a hotel pre-pick
-- which of its several active taxi companies should handle a given route,
-- so accept_transfer_request can auto-assign it instead of always leaving
-- the transfer unassigned for staff to pick manually (RoutesTab's new
-- "Compagnia taxi predefinita" field, per the user's own request).
--
-- Covers: a route with an active default auto-assigns on accept; a route
-- with no default leaves the transfer unassigned (manual "option 1"
-- still applies); and a route whose default company has since been
-- deactivated for the hotel falls back to unassigned too, rather than
-- silently assigning a company the hotel no longer uses.
begin;
create extension if not exists pgtap;
select plan(6);

insert into hotels (id, name, timezone, active) values
  ('00000113-0000-0000-0000-00000000ff01', 'Hotel Transfer QA Tredici', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000113-0000-0000-0000-00000000ff01' and mo.slug = 'transfers';

insert into auth.users (id) values
  ('00000113-0000-0000-0000-000000000a01'); -- property_admin at H1
insert into profiles (id, full_name) values
  ('00000113-0000-0000-0000-000000000a01', 'Admin 113');
insert into memberships (profile_id, property_id, role_id, status)
select '00000113-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000113-0000-0000-0000-00000000ff01' and r.slug = 'property_admin';

insert into service_partners (id, kind, name) values
  ('00000113-0000-0000-0000-00000000bb01', 'taxi_company', 'Taxi Company Tredici Uno'),
  ('00000113-0000-0000-0000-00000000bb02', 'taxi_company', 'Taxi Company Tredici Due');

-- TC1 stays active for H1 throughout; TC2 starts active (so route C's
-- default is valid when set) and is deactivated afterward, to prove a
-- stale default is not silently honored.
insert into service_partner_terms (service_partner_id, hotel_id, active) values
  ('00000113-0000-0000-0000-00000000bb01', '00000113-0000-0000-0000-00000000ff01', true),
  ('00000113-0000-0000-0000-00000000bb02', '00000113-0000-0000-0000-00000000ff01', true);

insert into transfer_routes (id, hotel_id, point_label, point_category, price_tiers, active, default_taxi_company_id) values
  ('00000113-0000-0000-0000-0000000e0a01', '00000113-0000-0000-0000-00000000ff01', 'Route A -- TC1 default', 'airport',
   '{"day": {}, "night": {}}'::jsonb, true, '00000113-0000-0000-0000-00000000bb01'),
  ('00000113-0000-0000-0000-0000000e0a02', '00000113-0000-0000-0000-00000000ff01', 'Route B -- no default', 'airport',
   '{"day": {}, "night": {}}'::jsonb, true, null),
  ('00000113-0000-0000-0000-0000000e0a03', '00000113-0000-0000-0000-00000000ff01', 'Route C -- stale default', 'airport',
   '{"day": {}, "night": {}}'::jsonb, true, '00000113-0000-0000-0000-00000000bb02');

-- TC2's link is dropped from H1 (Impostazioni "Rimuovi") after route C
-- already defaults to it -- the exact scenario the migration's own header
-- calls out.
update service_partner_terms set active = false
where service_partner_id = '00000113-0000-0000-0000-00000000bb02' and hotel_id = '00000113-0000-0000-0000-00000000ff01';

insert into transfer_requests (
  id, hotel_id, status, guest_first_name, guest_last_name, pax, bags_personal, bags_cabin, bags_standard, bags_large,
  transfer_date, transfer_time, direction, route_id, route_from, route_to, locale, source
) values
  ('00000113-0000-0000-0000-00000000c001', '00000113-0000-0000-0000-00000000ff01', 'pending', 'Mario', 'RouteA',
   2, 0, 0, 0, 0, current_date + 5, '10:00', 'arrival', '00000113-0000-0000-0000-0000000e0a01', 'Route A -- TC1 default', 'Hotel', 'it', 'guest'),
  ('00000113-0000-0000-0000-00000000c002', '00000113-0000-0000-0000-00000000ff01', 'pending', 'Luigi', 'RouteB',
   2, 0, 0, 0, 0, current_date + 5, '10:00', 'arrival', '00000113-0000-0000-0000-0000000e0a02', 'Route B -- no default', 'Hotel', 'it', 'guest'),
  ('00000113-0000-0000-0000-00000000c003', '00000113-0000-0000-0000-00000000ff01', 'pending', 'Peach', 'RouteC',
   2, 0, 0, 0, 0, current_date + 5, '10:00', 'arrival', '00000113-0000-0000-0000-0000000e0a03', 'Route C -- stale default', 'Hotel', 'it', 'guest');

create temp table test_ids (label text, id uuid);
grant select, insert on test_ids to authenticated, anon;

set local role authenticated;
set local request.jwt.claim.sub = '00000113-0000-0000-0000-000000000a01';
select lives_ok(
  $$ select accept_transfer_request('00000113-0000-0000-0000-00000000c001') $$,
  'route A''s request is accepted'
);
select lives_ok(
  $$ select accept_transfer_request('00000113-0000-0000-0000-00000000c002') $$,
  'route B''s request is accepted'
);
select lives_ok(
  $$ select accept_transfer_request('00000113-0000-0000-0000-00000000c003') $$,
  'route C''s request is accepted'
);
reset role;

select is(
  (select taxi_company_id from transfers where request_id = '00000113-0000-0000-0000-00000000c001'),
  '00000113-0000-0000-0000-00000000bb01'::uuid,
  'route A auto-assigns its active default (TC1)'
);
select is(
  (select taxi_company_id from transfers where request_id = '00000113-0000-0000-0000-00000000c002'),
  null::uuid,
  'route B stays unassigned (no default set)'
);
select is(
  (select taxi_company_id from transfers where request_id = '00000113-0000-0000-0000-00000000c003'),
  null::uuid,
  'route C''s stale default (TC2, deactivated for H1 since) is not honored -- falls back to unassigned'
);

select * from finish();
rollback;
