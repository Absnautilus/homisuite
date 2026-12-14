-- 20261214160000_core_pms_integration_rpcs (Hotel Core PMS ownership,
-- step 1): core_get_pms_integration_status / core_save_pms_integration.
--
-- Covers: a property_admin with NO Housekeeping profile and NO module
-- entitlement can read and save their own property's PMS configuration
-- (the whole point: PMS setup no longer depends on Housekeeping); a
-- receptionist at the same property and a property_admin at another
-- property are refused; credentials are never returned and a null
-- credential keeps the stored one; a non-Oracle gateway URL is refused;
-- every save is audited without the secret; anon cannot call either.
begin;
create extension if not exists pgtap;
select plan(11);

insert into hotels (id, name, timezone, active) values
  ('00000112-0000-0000-0000-00000000ff01', 'Hotel PMS QA Uno', 'Europe/Rome', true),
  ('00000112-0000-0000-0000-00000000ff02', 'Hotel PMS QA Due', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into auth.users (id, confirmation_token, recovery_token, email_change_token_new, email_change, phone_change, phone_change_token, reauthentication_token, email_change_token_current) values
  ('00000112-0000-0000-0000-000000000a01', '', '', '', '', '', '', '', ''), -- property_admin @ H1
  ('00000112-0000-0000-0000-000000000a02', '', '', '', '', '', '', '', ''), -- receptionist @ H1
  ('00000112-0000-0000-0000-000000000a03', '', '', '', '', '', '', '', ''); -- property_admin @ H2
insert into profiles (id, full_name) values
  ('00000112-0000-0000-0000-000000000a01', 'QA112 Admin H1'),
  ('00000112-0000-0000-0000-000000000a02', 'QA112 Reception H1'),
  ('00000112-0000-0000-0000-000000000a03', 'QA112 Admin H2');
insert into memberships (profile_id, property_id, role_id, status)
select '00000112-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000112-0000-0000-0000-00000000ff01' and r.slug = 'property_admin';
insert into memberships (profile_id, property_id, role_id, status)
select '00000112-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000112-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';
insert into memberships (profile_id, property_id, role_id, status)
select '00000112-0000-0000-0000-000000000a03', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000112-0000-0000-0000-00000000ff02' and r.slug = 'property_admin';

create temp table qa112 on commit drop as
select m.platform_property_id as p1
from legacy_property_mapping m
where m.legacy_hotel_id = '00000112-0000-0000-0000-00000000ff01';
grant select on qa112 to authenticated, anon;

-- === read: allowed path, no Housekeeping profile or entitlement ===
set local role authenticated;
set local request.jwt.claim.sub = '00000112-0000-0000-0000-000000000a01';
select is(
  (select mode from core_get_pms_integration_status((select p1 from qa112))),
  'manual'::stay_source,
  'property_admin without a Housekeeping profile reads status; no row yet falls back to manual'
);

-- === save: allowed path ===
select lives_ok(
  $$ select core_save_pms_integration((select p1 from qa112), 'opera', 'HTL01', 'ENT01',
       'https://qa.hospitality-api.eu-frankfurt-1.ocs.oraclecloud.com', 'client-id', 'client-secret', 'app-key') $$,
  'property_admin saves an OHIP configuration for their own property'
);
select is(
  (select has_credentials from core_get_pms_integration_status((select p1 from qa112))),
  true,
  'status reports has_credentials=true after saving client id and secret'
);
select ok(
  not exists (
    select 1 from information_schema.routines r
    join information_schema.parameters p on p.specific_name = r.specific_name
    where r.routine_name = 'core_get_pms_integration_status'
      and p.parameter_mode = 'OUT' and p.parameter_name ilike '%secret%'),
  'the status function has no output column carrying a secret'
);

-- a save with null credentials keeps the stored ones
select core_save_pms_integration((select p1 from qa112), 'opera', 'HTL02', 'ENT01',
  'https://qa.hospitality-api.eu-frankfurt-1.ocs.oraclecloud.com', null, null, null);
reset role;
select is(
  (select ohip_client_secret from pms_integrations where hotel_id = '00000112-0000-0000-0000-00000000ff01'),
  'client-secret',
  'a save with null credentials keeps the stored secret'
);

-- === gateway validation ===
set local role authenticated;
set local request.jwt.claim.sub = '00000112-0000-0000-0000-000000000a01';
select throws_ok(
  $$ select core_save_pms_integration((select p1 from qa112), 'opera', 'HTL01', 'ENT01',
       'https://attacker.example.com/oraclecloud.com', null, null, null) $$,
  'P0001', 'invalid gateway url',
  'a gateway URL outside oraclecloud.com is refused'
);
reset role;

-- === refused callers ===
set local role authenticated;
set local request.jwt.claim.sub = '00000112-0000-0000-0000-000000000a02';
select throws_ok(
  $$ select * from core_get_pms_integration_status((select p1 from qa112)) $$,
  'P0001', 'not authorized',
  'a receptionist at the same property cannot read the PMS configuration'
);
select throws_ok(
  $$ select core_save_pms_integration((select p1 from qa112), 'manual', null, null, null, null, null, null) $$,
  'P0001', 'not authorized',
  'a receptionist at the same property cannot save the PMS configuration'
);
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000112-0000-0000-0000-000000000a03';
select throws_ok(
  $$ select * from core_get_pms_integration_status((select p1 from qa112)) $$,
  'P0001', 'not authorized',
  'a property_admin of another property cannot read this property''s configuration'
);
reset role;

-- === audit ===
select ok(
  (select count(*) = 2
     and bool_and(not (new_value::text ilike '%client-secret%'))
     and bool_and(not (new_value::text ilike '%client-id%'))
   from audit_logs
   where action = 'core.pms_integration.save'
     and property_id = (select p1 from qa112)),
  'both saves are audited, and no audit row contains a credential'
);

-- === anon ===
select ok(
  not has_function_privilege('anon', 'public.core_save_pms_integration(uuid, public.stay_source, text, text, text, text, text, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.core_get_pms_integration_status(uuid)', 'EXECUTE'),
  'anon cannot execute either function'
);

select * from finish();
rollback;
