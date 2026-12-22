begin;
create extension if not exists pgtap;
select plan(11);
insert into hotels(id,name,timezone,active) values ('11400000-0000-0000-0000-000000000001','Test fleet','Europe/Rome',true);
select backfill_legacy_property_mapping();
insert into property_modules(property_id,module_id,enabled)
select m.platform_property_id,mo.id,true from legacy_property_mapping m,modules mo
where m.legacy_hotel_id='11400000-0000-0000-0000-000000000001' and mo.slug='transfers';

insert into auth.users(id) values ('11400000-0000-0000-0000-000000000002'),('11400000-0000-0000-0000-000000000003');
insert into service_partners(id,name,kind) values ('11400000-0000-0000-0000-000000000004','Fleet A','taxi_company'),('11400000-0000-0000-0000-000000000005','Fleet B','taxi_company');
insert into service_partner_users(auth_user_id,service_partner_id,full_name) values
('11400000-0000-0000-0000-000000000002','11400000-0000-0000-0000-000000000004','User A'),
('11400000-0000-0000-0000-000000000003','11400000-0000-0000-0000-000000000005','User B');
insert into service_partner_terms(service_partner_id,hotel_id,active) values
('11400000-0000-0000-0000-000000000004','11400000-0000-0000-0000-000000000001',true);
insert into transfer_routes(hotel_id,point_label,point_category,price_tiers,active,default_taxi_company_id)
values('11400000-0000-0000-0000-000000000001','Airport','airport','{"day":{"1-4":65},"night":{}}',true,'11400000-0000-0000-0000-000000000004');
insert into transfer_drivers(id,service_partner_id,name,phone) values
('11400000-0000-0000-0000-000000000006','11400000-0000-0000-0000-000000000004','Driver A','123'),
('11400000-0000-0000-0000-000000000007','11400000-0000-0000-0000-000000000004','Driver B','456');
insert into transfers(id,hotel_id,taxi_company_id,status,guest_first_name,guest_last_name,pax,transfer_date,transfer_time,direction,route_from,route_to)
select x::uuid,'11400000-0000-0000-0000-000000000001','11400000-0000-0000-0000-000000000004','confirmed','Sample','Guest',4,current_date,'12:00','arrival','A','B'
from unnest(array['11400000-0000-0000-0000-000000000008','11400000-0000-0000-0000-000000000009']) x;

set local role authenticated;
set local request.jwt.claim.sub='11400000-0000-0000-0000-000000000002';
insert into partner_vehicles(partner_id,label,seats) values
('11400000-0000-0000-0000-000000000004','Van',6),('11400000-0000-0000-0000-000000000004','Small',2);
select is((select count(*) from partner_route_prices()),1::bigint,'company sees its active route');
select lives_ok($$select partner_dispatch('11400000-0000-0000-0000-000000000008','11400000-0000-0000-0000-000000000006',(select id from partner_vehicles where label='Van'))$$,'dispatch');
select throws_ok($$select partner_dispatch('11400000-0000-0000-0000-000000000008','11400000-0000-0000-0000-000000000006',(select id from partner_vehicles where label='Small'))$$,'P0001','vehicle_unavailable','capacity');
select throws_ok($$update partner_vehicles set active=false where label='Van'$$,'P0001','vehicle_in_use','cannot disable busy vehicle');
select throws_ok($$select partner_dispatch('11400000-0000-0000-0000-000000000009','11400000-0000-0000-0000-000000000006',null)$$,'P0001','driver_busy','driver collision');
select throws_ok($$select partner_dispatch('11400000-0000-0000-0000-000000000009','11400000-0000-0000-0000-000000000007',(select id from partner_vehicles where label='Van'))$$,'23505',null,'vehicle collision');
select is((select status from transfers where id='11400000-0000-0000-0000-000000000009'),'confirmed','failed dispatch is atomic');
reset role;
update transfer_drivers set active=false where id='11400000-0000-0000-0000-000000000006';
set local role authenticated;
select throws_ok($$select partner_update_trip_status('11400000-0000-0000-0000-000000000008','in_progress')$$,'P0001','driver_unavailable','a suspended driver cannot start a trip');
set local request.jwt.claim.sub='11400000-0000-0000-0000-000000000003';
select is((select count(*) from partner_vehicles),0::bigint,'fleet isolation');
select is((select count(*) from partner_route_prices()),0::bigint,'route isolation');
select throws_ok($$select partner_dispatch('11400000-0000-0000-0000-000000000008','11400000-0000-0000-0000-000000000006',null)$$,'P0001','invalid_transfer','dispatch isolation');
select * from finish();
rollback;
