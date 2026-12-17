-- Hotel Core inventory must work without the Housekeeping entitlement.
-- Extended (Fase 1 step 1, 20261129130000): the new granular
-- core.rooms.read/manage, core.stays.read/manage capabilities: a
-- receptionist now has real Core read access and stays.manage, Platform
-- Admin's existing operational-session read-only access (never write), and
-- the one impersonated write this step adds (checkout).
begin;
create extension if not exists pgtap;
select plan(24);

insert into hotels (id,name,timezone,active) values
 ('00000092-0000-0000-0000-00000000ff01','Core Only A','Europe/Rome',true),
 ('00000092-0000-0000-0000-00000000ff02','Core Only B','Europe/Rome',true);
select backfill_legacy_property_mapping();
insert into auth.users(id) values
 ('00000092-0000-0000-0000-000000000a01'),
 ('00000092-0000-0000-0000-000000000a02');
insert into profiles(id,full_name) values
 ('00000092-0000-0000-0000-000000000a01','Core Admin'),
 ('00000092-0000-0000-0000-000000000a02','Core Reception');
insert into memberships(id,profile_id,property_id,role_id,status)
select '00000092-0000-0000-0000-0000000d0001',
 '00000092-0000-0000-0000-000000000a01',m.platform_property_id,r.id,'active'
from legacy_property_mapping m,roles r
where m.legacy_hotel_id='00000092-0000-0000-0000-00000000ff01'
and r.slug='property_admin';
insert into memberships(id,profile_id,property_id,role_id,status)
select '00000092-0000-0000-0000-0000000d0002',
 '00000092-0000-0000-0000-000000000a02',m.platform_property_id,r.id,'active'
from legacy_property_mapping m,roles r
where m.legacy_hotel_id='00000092-0000-0000-0000-00000000ff01'
and r.slug='receptionist';

-- No guest_requests entitlement is enabled for either fixture property.
select is(
 (select count(*)::int from property_modules pm join modules mo on mo.id=pm.module_id
 join legacy_property_mapping lm on lm.platform_property_id=pm.property_id
 where lm.legacy_hotel_id='00000092-0000-0000-0000-00000000ff01'
 and mo.slug='guest_requests' and pm.enabled),0,
 'Housekeeping is disabled');

select platform_property_id as core_property_a from legacy_property_mapping where legacy_hotel_id='00000092-0000-0000-0000-00000000ff01' \gset
select platform_property_id as core_property_b from legacy_property_mapping where legacy_hotel_id='00000092-0000-0000-0000-00000000ff02' \gset
set local role authenticated;
set local request.jwt.claim.sub='00000092-0000-0000-0000-000000000a01';
select is(
 core_hotel_id_for_property(:'core_property_a'::uuid),
 '00000092-0000-0000-0000-00000000ff01'::uuid,
 'Core admin resolves the hotel without module entitlement');
select lives_ok(
 $$insert into rooms(id,hotel_id,room_number)
 values('00000092-0000-0000-0000-00000000aa01','00000092-0000-0000-0000-00000000ff01','101')$$,
 'Core admin creates room with Housekeeping disabled');
-- check_in_at is 2 days in the past (not now()): pgTAP runs this whole file
-- in one transaction, where now() is frozen at the transaction's start, so
-- a later impersonated checkout's check_out_at = now() would otherwise
-- collide exactly with a check_in_at of now() and trip
-- stays_checkout_after_checkin (check_out_at > check_in_at).
select lives_ok(
 $$insert into stays(hotel_id,room_id,guest_last_name,check_in_at,check_out_at)
 values('00000092-0000-0000-0000-00000000ff01','00000092-0000-0000-0000-00000000aa01','Core Guest',now()-interval '2 days',now()+interval '1 day')$$,
 'Core admin creates stay with Housekeeping disabled');
select is(
 (select count(*)::int from stays where hotel_id='00000092-0000-0000-0000-00000000ff01'),1,
 'Core admin reads its stay');

select is(
 core_hotel_id_for_property(:'core_property_b'::uuid),
 null::uuid, 'Core admin cannot resolve a different organization property');

-- A Core administrator may manage only their own mapped hotel.
select is(
 (select count(*)::int from rooms where hotel_id='00000092-0000-0000-0000-00000000ff02'),
 0, 'Core admin cannot read another hotel inventory');
select throws_ok(
 $rls$insert into rooms(hotel_id,room_number)
 values('00000092-0000-0000-0000-00000000ff02','CROSS-HOTEL')$rls$,
 '42501',null,'Core admin cannot insert rooms into another hotel');
select is(
 (select count(*)::int from stays where hotel_id='00000092-0000-0000-0000-00000000ff02'),
 0, 'Core admin cannot read another hotel stays');

set local request.jwt.claim.sub='00000092-0000-0000-0000-000000000a02';
select is(
 core_hotel_id_for_property(:'core_property_a'::uuid),
 '00000092-0000-0000-0000-00000000ff01'::uuid,
 'receptionist resolves the hotel via the bridge''s new core.rooms.read/core.stays.read branch (20261129140000) -- without it, the frontend could never reach rooms/stays RLS at all');
select is((select count(*)::int from stays where hotel_id='00000092-0000-0000-0000-00000000ff01'),1,
 'receptionist now reads Core stays via the new core.stays.read grant (Fase 1''s real gap)');
select is((select count(*)::int from rooms where hotel_id='00000092-0000-0000-0000-00000000ff01'),1,
 'receptionist reads Core rooms via the new core.rooms.read grant');
select throws_ok(
 $$insert into rooms(hotel_id,room_number) values('00000092-0000-0000-0000-00000000ff01','DENIED')$$,
 '42501',null,'receptionist still cannot create Core rooms (no core.rooms.manage)');
select lives_ok(
 $$update stays set check_out_at = check_out_at + interval '1 day'
 where hotel_id='00000092-0000-0000-0000-00000000ff01'$$,
 'receptionist can update a stay via the new core.stays.manage grant');

-- ---------------------------------------------------------------------------
-- Platform Admin: read-only via the same platform_operational_read_allowed()
-- every other module already uses (not reinvented); write stays denied even
-- with an active session. Impersonated write via
-- platform_impersonated_checkout_stay -- acting as the receptionist above,
-- never as Admin Master herself.
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users(id) values ('00000092-0000-0000-0000-000000000a03');
insert into profiles(id,full_name) values ('00000092-0000-0000-0000-000000000a03','Platform Admin 091');
insert into platform_admins(id,profile_id,status) values
 ('00000092-0000-0000-0000-00000000a303','00000092-0000-0000-0000-000000000a03','active');
insert into platform_admin_permissions(platform_admin_id,permission_slug) values
 ('00000092-0000-0000-0000-00000000a303','platform.support.read'),
 ('00000092-0000-0000-0000-00000000a303','platform.impersonation.write');

set local role authenticated;
set local request.jwt.claim.sub='00000092-0000-0000-0000-000000000a03';
set local request.jwt.claims='{"aal":"aal2"}';
select is(
 (select count(*)::int from rooms where hotel_id='00000092-0000-0000-0000-00000000ff01'),0,
 'Admin Master with no open operational session reads nothing, even with full permission + MFA');

select lives_ok(
 format($f$select platform_open_operational_session(%L::uuid, 'fase 1 smoke test')$f$, :'core_property_a'),
 'Admin Master opens a plain operational session on property A');
select is(
 (select count(*)::int from rooms where hotel_id='00000092-0000-0000-0000-00000000ff01'),1,
 'with an active session, Admin Master reads Core rooms (platform_operational_read_allowed extension)');
select is(
 (select count(*)::int from stays where hotel_id='00000092-0000-0000-0000-00000000ff01'),1,
 'with an active session, Admin Master reads Core stays');
select throws_ok(
 $$insert into rooms(hotel_id,room_number) values('00000092-0000-0000-0000-00000000ff01','ADMIN-DENIED')$$,
 '42501',null,'Admin Master cannot write rooms from an ordinary (non-impersonated) operational session');

select throws_ok(
 $$select platform_impersonated_checkout_stay(
   (select id from stays where hotel_id='00000092-0000-0000-0000-00000000ff01'),
   '00000092-0000-0000-0000-0000000d0002'
 )$$,
 '42501',null,'the impersonated checkout RPC is denied without an impersonation session (a plain operational session is not enough)');

select lives_ok(
 format($f$select platform_open_impersonation_session(%L::uuid, '00000092-0000-0000-0000-0000000d0002', 'fase 1 smoke test')$f$, :'core_property_a'),
 'Admin Master opens an impersonation session, acting as the receptionist');
select lives_ok(
 $$select platform_impersonated_checkout_stay(
   (select id from stays where hotel_id='00000092-0000-0000-0000-00000000ff01'),
   '00000092-0000-0000-0000-0000000d0002'
 )$$,
 'the impersonated checkout succeeds, acting as a receptionist who genuinely holds core.stays.manage');
select is(
 (select status from stays where hotel_id='00000092-0000-0000-0000-00000000ff01'),
 'closed',
 'the stay is actually closed by the impersonated write');

reset role;
select is(
 (select action from platform_audit_log where target_id = (select id from stays where hotel_id='00000092-0000-0000-0000-00000000ff01') order by created_at desc limit 1),
 'platform.impersonated_stay_checked_out',
 'the impersonated checkout is attributed in the platform audit log, never indistinguishable from the receptionist''s own action');

select * from finish();
rollback;
