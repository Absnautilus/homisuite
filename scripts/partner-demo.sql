-- Disposable local DB only. Provide the three Auth Admin createUser ids via psql -v.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if exists(select from hotels) then raise exception 'requires empty local sandbox'; end if;
end $$;
insert into hotels(name,timezone,active) values('Locanda delle Comete · Demo','Europe/Rome',true) returning id as hotel \gset
select backfill_legacy_property_mapping();
insert into property_modules(property_id,module_id,enabled)
select legacy_hotel_property_id(:'hotel'),id,true from modules where slug in ('experiences','specials','dining');
insert into service_partners(kind,name) values('restaurant','Osteria Luna') returning id as dining \gset
insert into service_partners(kind,name) values('experience_operator','Orbite Tours') returning id as tours \gset
insert into service_partners(kind,name) values('other','Fiori di Marte') returning id as gifts \gset
insert into service_partner_users(auth_user_id,service_partner_id,full_name) values
(:'restaurant_user',:'dining','Luna Demo'),(:'experience_user',:'tours','Orbite Demo'),(:'special_user',:'gifts','Marte Demo');
insert into service_partner_terms(service_partner_id,hotel_id,commercial_agreement,commission_rate)
select id,:'hotel','partner_commission',12 from service_partners where id in (:'dining',:'tours',:'gifts');
insert into dining_categories(hotel_id,name) values(:'hotel','Cena') returning id as dc \gset
insert into restaurants(hotel_id,category_id,partner_id,name) values(:'hotel',:'dc',:'dining','Osteria Luna') returning id as rid \gset
insert into experience_categories(hotel_id,name) values(:'hotel','Natura') returning id as ec \gset
insert into experiences(hotel_id,category_id,partner_id,name,cancellation_terms,variants) values
(:'hotel',:'ec',:'tours','Escursione al lago','{"it":"Cancellazione gratuita fino a 24 ore prima","en":"Free cancellation up to 24 hours before departure"}',
'[{"id":"19d72961-b120-404d-937f-ccc8101f25ae","name":"Alba","minutes":90,"capacity":6,"tiers":[{"min":1,"max":2,"price":25,"mode":"person"},{"min":3,"max":6,"price":70,"mode":"group"}]}]') returning id as eid \gset
insert into special_categories(hotel_id,name) values(:'hotel','Regali') returning id as sc \gset
insert into specials(hotel_id,category_id,partner_id,name,price) values(:'hotel',:'sc',:'gifts','Bouquet di stagione',35) returning id as sid \gset
insert into restaurant_reservation_requests(hotel_id,restaurant_id,guest_name,party_size,reservation_date,reservation_time,confirmation_status)
select :'hotel',:'rid','Demo '||n,n,current_date+n,'20:00',case when n=1 then 'confirmed' else 'new' end from generate_series(1,3) n;
insert into experience_reservation_requests(hotel_id,experience_id,guest_name,party_size,reservation_date,reservation_time,confirmation_status,variant_id)
select :'hotel',:'eid','Demo '||n,n,current_date+n,'08:00',case when n=1 then 'confirmed' else 'pending' end,'19d72961-b120-404d-937f-ccc8101f25ae' from generate_series(1,3) n;
insert into special_orders(hotel_id,special_id,guest_name,requested_date,status)
select :'hotel',:'sid','Demo '||n,current_date+n,case when n=1 then 'completed' else 'requested' end from generate_series(1,3) n;
commit;
notify pgrst,'reload schema';
