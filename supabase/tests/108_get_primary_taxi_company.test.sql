-- 20261208100000_get_primary_taxi_company (Fase 5 -- Homisuite Roadmap,
-- "Transfer", step 4 follow-up): hotels has no RLS select policy at all
-- for a plain Core-platform staff member, so the admin UI's Settings tab
-- needs a narrow, explicitly-permission-checked security definer read,
-- mirroring set_primary_taxi_company's own existing write-side shape.
--
-- Covers: transfers.manage and transfers.view (receptionist) can both
-- read the hotel's primary taxi company; dining.manage alone (no
-- transfers.view) is rejected; a receptionist at an unrelated hotel is
-- rejected too.
begin;
create extension if not exists pgtap;
select plan(4);

insert into hotels (id, name, timezone, active) values
  ('00000110-0000-0000-0000-00000000ff01', 'Hotel Step4b QA Uno', 'Europe/Rome', true),
  ('00000110-0000-0000-0000-00000000ff02', 'Hotel Step4b QA Due', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id in ('00000110-0000-0000-0000-00000000ff01', '00000110-0000-0000-0000-00000000ff02')
  and mo.slug = 'transfers';

insert into roles (id, slug, display_name, scope, is_system, rank) values
  ('00000110-0000-0000-0000-0000000e0e01', 'qa110_dining_only', 'QA110 Dining Only', 'property', false, 11),
  ('00000110-0000-0000-0000-0000000e0e02', 'qa110_transfers_only', 'QA110 Transfers Only', 'property', false, 12);
insert into role_permissions (role_id, permission_id)
select '00000110-0000-0000-0000-0000000e0e01'::uuid, id from permissions where slug = 'dining.manage'
union all
select '00000110-0000-0000-0000-0000000e0e02'::uuid, id from permissions where slug in ('transfers.manage', 'transfers.view');

insert into auth.users (id, confirmation_token, recovery_token, email_change_token_new, email_change, phone_change, phone_change_token, reauthentication_token, email_change_token_current) values
  ('00000110-0000-0000-0000-000000000a01', '', '', '', '', '', '', '', ''), -- dining.manage @ H1
  ('00000110-0000-0000-0000-000000000a02', '', '', '', '', '', '', '', ''), -- transfers.manage+view @ H1
  ('00000110-0000-0000-0000-000000000a03', '', '', '', '', '', '', '', ''), -- receptionist @ H1 (transfers.view)
  ('00000110-0000-0000-0000-000000000a04', '', '', '', '', '', '', '', ''); -- receptionist @ H2 (unrelated)
insert into profiles (id, full_name) values
  ('00000110-0000-0000-0000-000000000a01', 'A01'),
  ('00000110-0000-0000-0000-000000000a02', 'A02'),
  ('00000110-0000-0000-0000-000000000a03', 'A03'),
  ('00000110-0000-0000-0000-000000000a04', 'A04');
insert into memberships (profile_id, property_id, role_id, status)
select '00000110-0000-0000-0000-000000000a01', m.platform_property_id, '00000110-0000-0000-0000-0000000e0e01', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000110-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000110-0000-0000-0000-000000000a02', m.platform_property_id, '00000110-0000-0000-0000-0000000e0e02', 'active'
from legacy_property_mapping m where m.legacy_hotel_id = '00000110-0000-0000-0000-00000000ff01';
insert into memberships (profile_id, property_id, role_id, status)
select '00000110-0000-0000-0000-000000000a03', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000110-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';
insert into memberships (profile_id, property_id, role_id, status)
select '00000110-0000-0000-0000-000000000a04', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000110-0000-0000-0000-00000000ff02' and r.slug = 'receptionist';

insert into service_partners (id, kind, name) values ('00000110-0000-0000-0000-00000000bb01', 'taxi_company', 'QA110 Taxi');
update hotels set primary_taxi_company_id = '00000110-0000-0000-0000-00000000bb01' where id = '00000110-0000-0000-0000-00000000ff01';

set local role authenticated;
set local request.jwt.claim.sub = '00000110-0000-0000-0000-000000000a02';
select is(
  get_primary_taxi_company('00000110-0000-0000-0000-00000000ff01'),
  '00000110-0000-0000-0000-00000000bb01'::uuid,
  'transfers.manage can read the hotel''s primary taxi company'
);
set local request.jwt.claim.sub = '00000110-0000-0000-0000-000000000a03';
select is(
  get_primary_taxi_company('00000110-0000-0000-0000-00000000ff01'),
  '00000110-0000-0000-0000-00000000bb01'::uuid,
  'transfers.view alone (receptionist) can also read it'
);
reset role;
set local role authenticated;
set local request.jwt.claim.sub = '00000110-0000-0000-0000-000000000a01';
select throws_ok(
  $$ select get_primary_taxi_company('00000110-0000-0000-0000-00000000ff01') $$,
  '42501', null, 'dining.manage alone (no transfers.view) is rejected'
);
set local request.jwt.claim.sub = '00000110-0000-0000-0000-000000000a04';
select throws_ok(
  $$ select get_primary_taxi_company('00000110-0000-0000-0000-00000000ff01') $$,
  '42501', null, 'receptionist at an unrelated hotel is rejected'
);
reset role;

select * from finish();
rollback;
