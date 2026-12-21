begin;
-- Qualify both sides. A bare hotel_id inside EXISTS resolves to the inner
-- relation and would fail to constrain old rows with inconsistent hotel IDs.
alter policy experience_reservation_requests_partner_read on experience_reservation_requests
  using (hotel_has_module(hotel_id,'experiences') and exists (
    select from experiences e
    where e.id=experience_reservation_requests.experience_id
      and e.hotel_id=experience_reservation_requests.hotel_id and is_active_partner_user(e.partner_id)
  ));
alter policy experience_reservation_requests_staff on experience_reservation_requests
  with check (has_permission(legacy_hotel_property_id(hotel_id),'experiences.view') and exists (
    select from experiences e
    where e.id=experience_reservation_requests.experience_id and e.hotel_id=experience_reservation_requests.hotel_id
  ));
-- Older clean installs lack the billing columns referenced by catalog_price.
alter table experience_reservation_requests
  add column if not exists unit_price numeric(10,2) check(unit_price>=0),
  add column if not exists discount_amount numeric(10,2) not null default 0 check(discount_amount>=0),
  add column if not exists surcharge_amount numeric(10,2) not null default 0 check(surcharge_amount>=0);
alter table special_orders
  add column if not exists unit_price numeric(10,2) check(unit_price>=0),
  add column if not exists discount_amount numeric(10,2) not null default 0 check(discount_amount>=0),
  add column if not exists surcharge_amount numeric(10,2) not null default 0 check(surcharge_amount>=0);
-- Keep catalog edits atomic and inherit the parent's public/staff policies.
create function valid_experience_options(options jsonb, terms jsonb) returns boolean
language plpgsql immutable set search_path = pg_catalog as $$
declare
  v jsonb;
  tier jsonb;
  last_max integer;
  ids text[] := '{}';
begin
  if jsonb_typeof(terms) <> 'object' or jsonb_typeof(options) <> 'array'
    or exists(select from jsonb_each(terms) where jsonb_typeof(value) <> 'string') then return false; end if;
  for v in select value from jsonb_array_elements(options) loop
    if (jsonb_typeof(v->'id') = 'string' and (v->>'id')::uuid is not null
      and not (v->>'id' = any(ids))
      and jsonb_typeof(v->'name') = 'string' and btrim(v->>'name') <> ''
      and jsonb_typeof(v->'minutes') = 'number' and (v->>'minutes')::int > 0
      and jsonb_typeof(v->'capacity') = 'number' and (v->>'capacity')::int > 0
      and jsonb_array_length(v->'tiers') > 0) is not true then return false; end if;
    ids := array_append(ids,v->>'id');
    last_max := 0;
    for tier in select value from jsonb_array_elements(v->'tiers') loop
      if (jsonb_typeof(tier->'min') = 'number' and jsonb_typeof(tier->'max') = 'number'
        and (tier->>'min')::int > last_max
        and (tier->>'max')::int between (tier->>'min')::int and (v->>'capacity')::int
        and tier->>'mode' in ('person','group')
        and jsonb_typeof(tier->'price') = 'number'
        and (tier->>'price')::numeric between 0 and 99999999.99
        and (tier->>'price')::numeric = round((tier->>'price')::numeric,2)) is not true then return false; end if;
      last_max := (tier->>'max')::int;
    end loop;
  end loop;
  return true;
exception when data_exception then return false;
end $$;

alter table experiences
  add column variants jsonb not null default '[]',
  add column cancellation_terms jsonb not null default '{}',
  add constraint valid_options check(valid_experience_options(variants,cancellation_terms));

alter table experience_reservation_requests
  add column if not exists completed_at timestamptz,
  add column variant_id text,
  add column accepted_quote jsonb;

create function experience_booking_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e experiences;
  v jsonb;
  tier jsonb;
  multiplier int;
  cap int;
begin
  if tg_op = 'INSERT' then
    select * into strict e from experiences where id=new.experience_id and hotel_id=new.hotel_id for share;
    if new.variant_id is not null or e.variants <> '[]' then
      select value into v from jsonb_array_elements(e.variants) where value->>'id'=new.variant_id;
      select value into tier from jsonb_array_elements(v->'tiers')
        where new.party_size between (value->>'min')::int and (value->>'max')::int;
      if tier is null then raise exception 'invalid_variant_or_party' using errcode='22023'; end if;
      new.unit_price := (tier->>'price')::numeric;
    else
      new.unit_price := e.price;
    end if;
    multiplier := case when tier->>'mode'='group' then 1 else new.party_size end;
    new.accepted_quote := jsonb_build_object('variant',v-'tiers','tier',tier,'currency','EUR',
      'unit',new.unit_price,'total',new.unit_price*multiplier,'terms',e.cancellation_terms);
  elsif new.accepted_quote is distinct from old.accepted_quote or new.variant_id is distinct from old.variant_id
    or new.experience_id <> old.experience_id or new.hotel_id <> old.hotel_id
    or (old.variant_id is not null and (new.party_size <> old.party_size or new.unit_price is distinct from old.unit_price)) then
    raise exception 'immutable_booking_quote' using errcode='23514';
  end if;
  if new.confirmation_status='confirmed' and new.variant_id is not null and
    (tg_op='INSERT' or old.confirmation_status<>'confirmed' or new.reservation_date<>old.reservation_date
      or new.reservation_time<>old.reservation_time) then
    perform pg_advisory_xact_lock(hashtextextended(new.experience_id::text || new.reservation_date::text || new.reservation_time::text,0));
    select (value->>'capacity')::int into cap from experiences e1,
      lateral jsonb_array_elements(e1.variants) where e1.id=new.experience_id and value->>'id'=new.variant_id;
    cap := least(cap,(new.accepted_quote#>>'{variant,capacity}')::int);
    if new.party_size + (select coalesce(sum(party_size),0) from experience_reservation_requests
      where experience_id=new.experience_id and variant_id=new.variant_id and reservation_date=new.reservation_date
      and reservation_time=new.reservation_time and confirmation_status='confirmed' and id<>new.id) > cap
      then raise exception 'capacity_exceeded' using errcode='23514'; end if;
  end if;
  return new;
end $$;
revoke all on function experience_booking_guard() from public, anon, authenticated;
create trigger guard_experience_booking before insert or update on experience_reservation_requests
  for each row execute function experience_booking_guard();

create function book_experience(
  p_token text,
  p_experience_id uuid,
  p_reservation_date date,
  p_reservation_time time,
  p_party_size int,
  p_special_requests text, p_variant_id text, p_expected jsonb
) returns experience_reservation_requests
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_stay stays%rowtype;
  v_room_number text;
  v_experience_hotel_id uuid;
  v_request experience_reservation_requests%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  -- Defense in depth: a guest with an otherwise-valid session at a hotel
  -- that never bought Experiences (or bought it and later disabled it)
  -- still can't write here, matching experiences_public_read's own gate.
  if not hotel_has_module(v_stay.hotel_id, 'experiences') then
    raise exception 'experiences_not_enabled' using errcode = '42501';
  end if;

  select e.hotel_id into v_experience_hotel_id
    from experiences e
    join experience_categories ec on ec.id = e.category_id
    where e.id = p_experience_id and e.hotel_id = v_stay.hotel_id and e.active and ec.active and ec.hotel_id=e.hotel_id for share of e;

  if v_experience_hotel_id is null then
    raise exception 'experience_not_found' using errcode = '22023';
  end if;

  if p_reservation_date is null then
    raise exception 'invalid_reservation_date' using errcode = '22023';
  end if;

  if p_reservation_time is null then
    raise exception 'invalid_reservation_time' using errcode = '22023';
  end if;

  if p_party_size is null or p_party_size < 1 or (p_variant_id is null and p_party_size > 20) then
    raise exception 'invalid_party_size' using errcode = '22023';
  end if;

  if p_special_requests is not null and char_length(p_special_requests) > 500 then
    raise exception 'special_requests_too_long' using errcode = '22023';
  end if;

  if p_reservation_date < current_date then
    raise exception 'reservation_in_past' using errcode = '22023';
  end if;

  -- Same real, data-driven bound as create_dining_reservation_request: no
  -- reason for a guest to book an experience after their own checkout.
  if p_reservation_date > v_stay.check_out_at::date then
    raise exception 'reservation_after_checkout' using errcode = '22023';
  end if;

  update guest_requests_guest_sessions set last_seen_at = now()
    where token_hash = encode(digest(p_token, 'sha256'), 'hex');

  perform pg_advisory_xact_lock(hashtextextended(v_stay.id::text || p_experience_id::text ||
    p_reservation_date::text || p_reservation_time::text,0));
  -- Idempotency: a double-tap or a retried request for the exact same
  -- experience/date/time returns the request already on file instead of
  -- creating a near-duplicate.
  select * into v_request
    from experience_reservation_requests
    where stay_id = v_stay.id
      and experience_id = p_experience_id
      and reservation_date = p_reservation_date
      and reservation_time = p_reservation_time
      and variant_id is not distinct from p_variant_id and party_size=p_party_size
      and confirmation_status <> 'cancelled'
    order by created_at desc
    limit 1;
  if v_request.id is not null then
    if p_expected is not null and p_expected is distinct from v_request.accepted_quote then
      raise exception 'quote_changed' using errcode='22023';
    end if;
    return v_request;
  end if;

  select r.room_number into v_room_number from rooms r where r.id = v_stay.room_id;

  insert into experience_reservation_requests (
    hotel_id, experience_id, stay_id, room_number, guest_name, party_size,
    reservation_date, reservation_time, special_requests, source, variant_id
  ) values (
    v_stay.hotel_id, p_experience_id, v_stay.id, v_room_number, v_stay.guest_last_name, p_party_size,
    p_reservation_date, p_reservation_time, p_special_requests, 'guest', p_variant_id
  )
  returning * into v_request;

  if p_expected is null and p_variant_id is null and v_request.accepted_quote->'terms'='{}' then
    return v_request;
  end if;
  if p_expected is distinct from v_request.accepted_quote then
    raise exception 'quote_changed' using errcode='22023';
  end if;
  return v_request;
end;
$$;

revoke all on function book_experience(text,uuid,date,time,int,text,text,jsonb) from public, authenticated;
grant execute on function book_experience(text,uuid,date,time,int,text,text,jsonb) to anon;
-- Keep the six-argument contract for unconfigured listings only.
create or replace function create_experience_reservation_request(
  p_token text, p_experience_id uuid, p_reservation_date date, p_reservation_time time,
  p_party_size int, p_special_requests text default null
) returns experience_reservation_requests language sql security definer set search_path=public,pg_temp as $$
  select book_experience(p_token,p_experience_id,p_reservation_date,p_reservation_time,
    p_party_size,p_special_requests,null,null)
$$;
commit;
