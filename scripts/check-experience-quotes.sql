-- Run with psql against a disposable migrated database. All fixtures roll back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  partner uuid;
  actor uuid := gen_random_uuid();
  h uuid;
  other_hotel uuid;
  cat uuid;
  item uuid;
  room uuid;
  stay uuid;
  variant text := gen_random_uuid()::text;
  options jsonb;
  q jsonb;
  b experience_reservation_requests;
  token text := gen_random_uuid()::text;
begin
  insert into hotels(name,timezone,active) values('Quote fixture','Europe/Rome',true) returning id into h;
  insert into hotels(name,timezone,active) values('Another fixture','Europe/Rome',true) returning id into other_hotel;
  perform backfill_legacy_property_mapping();
  insert into property_modules(property_id,module_id,enabled)
    select legacy_hotel_property_id(h),id,true from modules where slug='experiences';
  insert into rooms(hotel_id,room_number) values(h,'123') returning id into room;
  insert into stays(hotel_id,room_id,guest_last_name,check_in_at,check_out_at,status)
    values(h,room,'Fixture',now()-interval '1 day',now()+interval '3 days','active') returning id into stay;
  insert into guest_requests_guest_sessions(stay_id,token_hash,expires_at)
    values(stay,encode(digest(token,'sha256'),'hex'),now()+interval '1 day');
  insert into experience_categories(hotel_id,name) values(h,'Test') returning id into cat;
  insert into experiences(hotel_id,category_id,name,price) values(h,cat,'Walk',15) returning id into item;
  insert into auth.users(id) values(actor);
  insert into service_partners(kind,name) values('restaurant','Test operator') returning id into partner;
  insert into service_partner_users(auth_user_id,service_partner_id,full_name) values(actor,partner,'Test');
  update experiences set partner_id=partner where id=item;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',actor::text,true);
  b := create_experience_reservation_request(token,item,current_date,'12:00',2);
  assert b.unit_price=15 and b.accepted_quote->>'total'='30.00';
  options := jsonb_build_array(jsonb_build_object('id',variant,'name','Lago','minutes',90,'capacity',4,
    'tiers','[{"min":1,"max":2,"price":12.5,"mode":"person"},{"min":3,"max":4,"price":35,"mode":"group"}]'::jsonb));
  assert not valid_experience_options(jsonb_set(options,'{0,tiers,1,min}','2'),'{}');
  assert not valid_experience_options(jsonb_set(options,'{0,tiers,1,max}','5'),'{}');
  assert not valid_experience_options(options||options,'{}');
  assert not valid_experience_options(options,'{"it":1}');
  update experiences set variants=options,cancellation_terms='{"it":"24 ore","en":"24 hours"}' where id=item;
  for n in 1..4 loop
    q:=jsonb_build_object('variant',(options->0)-'tiers','currency','EUR','terms','{"it":"24 ore","en":"24 hours"}'::jsonb,
      'tier',options->0->'tiers'->(case when n<=2 then 0 else 1 end),
      'unit',case when n<=2 then 12.5 else 35 end,'total',case when n<=2 then 12.5*n else 35 end);
    b:=book_experience(token,item,current_date,'13:00',n,null,variant,q);
    assert b.accepted_quote=q;
    if n=2 then perform confirm_experience_reservation(b.id,'confirmed'); end if;
  end loop;
  begin
    perform confirm_experience_reservation(b.id,'confirmed');
    raise exception 'slot overflow';
  exception when check_violation then null; end;
  begin
    perform book_experience(token,item,current_date,'15:00',4,null,variant,jsonb_set(q,'{total}','1'));
    raise exception 'tampered price accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform book_experience(token,item,current_date,'15:00',5,null,variant,q);
    raise exception 'party overflow';
  exception when invalid_parameter_value then null; end;
  begin
    update experience_reservation_requests set accepted_quote='{}' where id=b.id;
    raise exception 'mutable snapshot';
  exception when check_violation then null; end;
  begin
    insert into experience_reservation_requests(hotel_id,experience_id,guest_name,party_size,reservation_date,reservation_time,variant_id)
      values(other_hotel,item,'Fixture',2,current_date,'12:00',variant);
    raise exception 'cross hotel';
  exception when no_data_found then null; end;
  update experiences set variants='[]',cancellation_terms='{}' where id=item;
  assert (select accepted_quote=q from experience_reservation_requests where id=b.id);
end $$;
rollback;
