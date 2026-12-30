begin;
create extension if not exists pgtap;
select plan(18);
insert into hotels(id,name,timezone,active) values ('11500000-0000-0000-0000-000000000001','Test fleet','Europe/Rome',true);
select backfill_legacy_property_mapping();
insert into property_modules(property_id,module_id,enabled)
select m.platform_property_id,mo.id,true from legacy_property_mapping m,modules mo
where m.legacy_hotel_id='11500000-0000-0000-0000-000000000001' and mo.slug='transfers';

insert into auth.users(id) values ('11500000-0000-0000-0000-000000000002'),('11500000-0000-0000-0000-000000000003');
insert into service_partners(id,name,kind) values ('11500000-0000-0000-0000-000000000004','Fleet A','taxi_company'),('11500000-0000-0000-0000-000000000005','Fleet B','taxi_company');
insert into service_partner_users(auth_user_id,service_partner_id,full_name) values
('11500000-0000-0000-0000-000000000002','11500000-0000-0000-0000-000000000004','User A'),
('11500000-0000-0000-0000-000000000003','11500000-0000-0000-0000-000000000005','User B');
insert into service_partner_terms(service_partner_id,hotel_id,active) values
('11500000-0000-0000-0000-000000000004','11500000-0000-0000-0000-000000000001',true);
insert into auth.users(id) values ('11500000-0000-0000-0000-000000000010');
insert into service_partner_users(id,auth_user_id,service_partner_id,full_name) values
 ('11500000-0000-0000-0000-000000000011','11500000-0000-0000-0000-000000000010','11500000-0000-0000-0000-000000000004','Operator A');
insert into partner_capabilities select id,service_partner_id,auth_user_id,'manager'
 from service_partner_users where auth_user_id='11500000-0000-0000-0000-000000000002';
update service_partner_terms set commission_rate=12,commercial_agreement='partner_commission'
 where service_partner_id='11500000-0000-0000-0000-000000000004';
insert into transfers(id,hotel_id,taxi_company_id,status,guest_first_name,guest_last_name,pax,transfer_date,transfer_time,direction,route_from,route_to,price)
values ('11500000-0000-0000-0000-000000000008','11500000-0000-0000-0000-000000000001','11500000-0000-0000-0000-000000000004','completed','Sample','Guest',4,current_date,'12:00','arrival','A','B',125);
set local role authenticated;
set local request.jwt.claim.sub='11500000-0000-0000-0000-000000000010';
select is((select count(*) from partner_statement()),0::bigint,'operators cannot view balances');
select throws_ok($$select partner_publish('11500000-0000-0000-0000-000000000004',null)$$,'42501',null,'operators cannot publish');
select throws_ok($$select partner_set_capability('11500000-0000-0000-0000-000000000011','manager')$$,'42501',null,'no self promotion');
set local request.jwt.claim.sub='11500000-0000-0000-0000-000000000002';
select is((select count(*) from partner_team()),2::bigint,'only own company');
select lives_ok($$select partner_set_capability('11500000-0000-0000-0000-000000000011','accounts')$$,'assign accounting');
insert into partner_profile_drafts values ('11500000-0000-0000-0000-000000000004','{"transfer":"yes","description":"visible","secret":"private"}');
select throws_ok($$select partner_publish('11500000-0000-0000-0000-000000000004','{}')$$,'P0001','draft_changed','reject stale preview');
select lives_ok($$select partner_publish(partner_id,fields) from partner_profile_drafts$$,'publish matching preview');
update partner_profile_drafts set fields='{"description":"changed"}';
set local role anon;
select is((select details from partner_directory where partner_id='11500000-0000-0000-0000-000000000004'),'{"transfer":"yes","description":"visible"}'::jsonb,'private fields and later edits remain private');
select throws_ok($$select * from partner_profile_drafts$$,'42501',null,'anonymous cannot read drafts');
set local role authenticated;
set local request.jwt.claim.sub='11500000-0000-0000-0000-000000000010';
select is((select amount from partner_statement()),15::numeric,'apply 12 percent to 125');
select throws_ok($$select partner_record_receipt('transfers','11500000-0000-0000-0000-000000000008',2,'ref')$$,'P0001','statement_changed','prevent wrong amount');
select lives_ok($$select partner_record_receipt('transfers','11500000-0000-0000-0000-000000000008',15,'ref')$$,'accounting records external settlement');
select throws_ok($$select partner_record_receipt('transfers','11500000-0000-0000-0000-000000000008',15,'ref')$$,'P0001','statement_changed','no duplicate');
set local request.jwt.claim.sub='11500000-0000-0000-0000-000000000002';
select partner_publish('11500000-0000-0000-0000-000000000004',null);
select is((select count(*) from partner_directory where partner_id='11500000-0000-0000-0000-000000000004'),0::bigint,'withdraw snapshot');
reset role;
update service_partner_terms set commission_rate=20 where service_partner_id='11500000-0000-0000-0000-000000000004';
-- Partners can't suspend accounts, so don't leave a partner as the audit actor.
set local request.jwt.claim.sub='';
update service_partner_users set active=false where id='11500000-0000-0000-0000-000000000011';
select is((select count(*) from partner_capabilities where member_id='11500000-0000-0000-0000-000000000011'),0::bigint,'suspension removes capability');
set local role authenticated;
set local request.jwt.claim.sub='11500000-0000-0000-0000-000000000002';
select is((select amount from partner_statement()),15::numeric,'recorded amount survives rate changes');
reset role;
insert into partner_capabilities select id,service_partner_id,auth_user_id,'manager'
 from service_partner_users where auth_user_id='11500000-0000-0000-0000-000000000003';
insert into service_partner_terms(service_partner_id,hotel_id,active,commercial_agreement,commission_rate)
 values('11500000-0000-0000-0000-000000000005','11500000-0000-0000-0000-000000000001',true,'partner_commission',12);
update transfers set taxi_company_id='11500000-0000-0000-0000-000000000005'
 where id='11500000-0000-0000-0000-000000000008';
set local role authenticated;
set local request.jwt.claim.sub='11500000-0000-0000-0000-000000000003';
select is((select count(*) from partner_statement()),0::bigint,'reassignment neither discloses nor reopens a settled item');
select throws_ok($$select partner_record_receipt('transfers','11500000-0000-0000-0000-000000000008',15,'ref2')$$,'P0001','statement_changed','a new partner cannot record the same settlement');
select * from finish();
rollback;
