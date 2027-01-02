-- 20261208120000_transfers_baggage_commission_staff_requests (Fase 5 --
-- Homisuite Roadmap, "Transfer" -- follow-up to step 4, from real pricing-
-- sheet feedback). See the migration's own header for the three changes:
-- baggage surcharge, per-route commission override, staff-entered
-- requests.
--
-- Covers: compute_transfer_quote's bag-surcharge math (over/at/under the
-- included allowance, and a null route returning null rather than
-- erroring); create_transfer_request (anon) folding the new surcharge
-- into its quote and still stamping source=guest; create_transfer_request_
-- staff letting transfers.view create a request (stamped source=staff,
-- created_by=caller, night-band price, nullable guest contact info) while
-- rejecting a caller with only dining.manage; and transfer_routes'
-- baggage/commission columns round-tripping.
begin;
create extension if not exists pgtap;
select plan(11);

insert into hotels (id, name, timezone, active) values
  ('00000112-0000-0000-0000-00000000ff01', 'Hotel Step4c QA', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000112-0000-0000-0000-00000000ff01' and mo.slug in ('transfers', 'dining');

insert into roles (id, slug, display_name, scope, is_system, rank) values
  ('00000112-0000-0000-0000-0000000e0e01', 'qa112_dining_only', 'QA112 Dining Only', 'property', false, 11);
insert into role_permissions (role_id, permission_id)
select '00000112-0000-0000-0000-0000000e0e01'::uuid, id from permissions where slug = 'dining.manage';

insert into auth.users (id, confirmation_token, recovery_token, email_change_token_new, email_change, phone_change, phone_change_token, reauthentication_token, email_change_token_current) values
  ('00000112-0000-0000-0000-000000000a01', '', '', '', '', '', '', '', ''), -- dining.manage only
  ('00000112-0000-0000-0000-000000000a02', '', '', '', '', '', '', '', ''); -- receptionist (transfers.view)
insert into profiles (id, full_name) values
  ('00000112-0000-0000-0000-000000000a01', 'A01'),
  ('00000112-0000-0000-0000-000000000a02', 'A02');
insert into memberships (profile_id, property_id, role_id, status)
select '00000112-0000-0000-0000-000000000a01', m.platform_property_id, '00000112-0000-0000-0000-0000000e0e01', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000112-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000112-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000112-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';

-- 1-4 pax day = 100, night = 110; per person, 1 personal item included free
-- (the other 3 types get no free allowance), 10/each extra bag after that,
-- whichever type it is
insert into transfer_routes (id, hotel_id, point_label, point_category, price_tiers, included_bags_personal, extra_bag_price, commission_type, commission_rate)
values ('00000112-0000-0000-0000-00000000aa01', '00000112-0000-0000-0000-00000000ff01', 'Aeroporto', 'airport',
  '{"day": {"1-4": 100}, "night": {"1-4": 110}}'::jsonb, 1, 10, 'fixed_amount', 40);

create temp table qa_slug as select guest_slug from hotels where id = '00000112-0000-0000-0000-00000000ff01';
grant select on qa_slug to anon;

select is(
  compute_transfer_quote('00000112-0000-0000-0000-00000000aa01', 2, 1, 1, 0, 1, '10:00'::time),
  120::numeric,
  'compute_transfer_quote folds the per-type bag surcharge onto the day/night pax-band price (1 personal within the 1x2 allowance, 1 cabin + 1 large with no allowance of their own = 2 over)'
);
select is(
  compute_transfer_quote('00000112-0000-0000-0000-00000000aa01', 2, 1, 0, 0, 0, '10:00'::time),
  100::numeric,
  'within the included personal-item allowance (1 per person) adds no surcharge'
);
select is(
  compute_transfer_quote(null, 2, 1, 0, 0, 0, '10:00'::time),
  null::numeric,
  'no route selected returns null, not an error'
);

set local role anon;
select is(
  (select quoted_price from create_transfer_request(
    (select guest_slug from qa_slug),
    'Mario', 'Rossi', 'mario@example.com', '333', 2, current_date + 2, '10:00'::time,
    'arrival', 'Aeroporto', 'Hotel', null, null, 1, 1, 0, 1, '00000112-0000-0000-0000-00000000aa01'
  )),
  120::numeric,
  'anon guest intake quotes the new per-type bag-aware price (1 personal within allowance, 1 cabin + 1 large with no allowance of their own = 2 over)'
);
reset role;
select is(
  (select source from transfer_requests where hotel_id = '00000112-0000-0000-0000-00000000ff01' and source = 'guest' limit 1),
  'guest',
  'the guest-submitted row is stamped source=guest'
);

set local role authenticated;
set local request.jwt.claim.sub = '00000112-0000-0000-0000-000000000a02';
select is(
  (select row(source, created_by) from create_transfer_request_staff(
    '00000112-0000-0000-0000-00000000ff01', 'Luigi', 'Verdi', 3, current_date + 3, '23:00'::time,
    'departure', 'Hotel', 'Aeroporto', null, null, null, null, 0, 0, 0, 0, '00000112-0000-0000-0000-00000000aa01'
  )),
  row('staff'::text, '00000112-0000-0000-0000-000000000a02'::uuid),
  'receptionist (transfers.view) can create a staff request, stamped source=staff and created_by=caller'
);
reset role;

select is(
  (select quoted_price from transfer_requests where source = 'staff' and guest_first_name = 'Luigi'),
  110::numeric,
  'the staff request got the night-band price (23:00 is night, 0 bags, no surcharge)'
);

set local role authenticated;
set local request.jwt.claim.sub = '00000112-0000-0000-0000-000000000a01';
select throws_ok(
  $$ select create_transfer_request_staff('00000112-0000-0000-0000-00000000ff01', 'X', 'Y', 1, current_date + 1, '10:00'::time, 'arrival', 'A', 'B') $$,
  '42501', null, 'dining.manage alone (no transfers.view) cannot create a staff request'
);
reset role;

select is(
  (select row(included_bags_personal, included_bags_cabin, included_bags_standard, included_bags_large, extra_bag_price, commission_type, commission_rate) from transfer_routes where id = '00000112-0000-0000-0000-00000000aa01'),
  row(1, 0, 0, 0, 10::numeric, 'fixed_amount'::text, 40::numeric),
  'the route carries its per-type baggage allowance/price and commission override'
);

select is(
  (select guest_email is null and guest_phone is null from transfer_requests where source = 'staff' and guest_first_name = 'Luigi'),
  true,
  'a staff-created request with no guest contact info is allowed'
);

select results_eq(
  $$ select has_function_privilege('authenticated', oid, 'execute'), has_function_privilege('anon', oid, 'execute')
     from pg_proc where proname = 'create_transfer_request_staff' $$,
  $$ values (true, false) $$,
  'only one create_transfer_request_staff exists, open to staff and closed to anon'
);

select * from finish();
rollback;
