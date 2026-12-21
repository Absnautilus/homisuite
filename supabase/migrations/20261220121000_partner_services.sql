begin;
-- No broad SELECT on special_orders or service_partner_terms (internal notes).
create function partner_catalog() returns table(
  module text, item uuid, name text, hotel text, rate numeric, basis text, method text
) language sql stable security definer set search_path=public,pg_temp as $$
  with catalog as (
    select 'dining' module,id,name,hotel_id,partner_id from restaurants
    union all select 'experiences',id,name,hotel_id,partner_id from experiences
    union all select 'specials',id,name,hotel_id,partner_id from specials
  )
  select c.module,c.id,c.name,h.name,t.commission_rate,t.commission_basis,t.commission_type
  from catalog c join hotels h on h.id=c.hotel_id
  left join service_partner_terms t on t.hotel_id=c.hotel_id and t.service_partner_id=c.partner_id
    and t.commercial_agreement='partner_commission'
  where is_active_partner_user(c.partner_id) and hotel_has_module(c.hotel_id,c.module)
$$;

create function partner_requests() returns table(
  module text, item uuid, id uuid, guest text, amount int, day date, at_time time, status text,
  quote jsonb, total numeric, note text
) language sql stable security definer set search_path=public,pg_temp as $$
  select 'experiences',e.id,r.id,r.guest_name,r.party_size,r.reservation_date,r.reservation_time,
    r.confirmation_status,r.accepted_quote,
    r.unit_price * case when r.accepted_quote#>>'{tier,mode}'='group' then 1 else r.party_size end
      - r.discount_amount + r.surcharge_amount,r.special_requests
  from experience_reservation_requests r join experiences e on (e.hotel_id,e.id)=(r.hotel_id,r.experience_id)
  where is_active_partner_user(e.partner_id) and hotel_has_module(e.hotel_id,'experiences')
  union all
  select 'specials',s.id,o.id,o.guest_name,coalesce(o.quantity,1),o.requested_date,o.requested_time,
    o.status,null,o.unit_price*coalesce(o.quantity,1)-o.discount_amount+o.surcharge_amount,o.note
  from special_orders o join specials s on (s.hotel_id,s.id)=(o.hotel_id,o.special_id)
  where is_active_partner_user(s.partner_id) and hotel_has_module(s.hotel_id,'specials')
$$;

-- One short-lived undo token per user. Reject intervening updates and relinking.
create table partner_last_decision(
  actor uuid primary key, token uuid not null default gen_random_uuid(), module text not null,
  previous_status text, previous_note text, request uuid not null, changed timestamptz not null, expires timestamptz not null
);
alter table partner_last_decision enable row level security;
revoke all on partner_last_decision from public,anon,authenticated;

create function partner_decide(p_module text,p_id uuid,p_accept boolean,p_undo uuid default null,p_note text default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
  stamp timestamptz;
  prior timestamptz;
  result uuid;
  original_status text;
  original_note text;
begin
  if p_undo is not null then
    delete from partner_last_decision where actor=auth.uid() and token=p_undo
      and request=p_id and module=p_module and expires>now() returning changed,previous_status,previous_note into prior,original_status,original_note;
    if not found then raise exception 'undo_expired'; end if;
  end if;
  if p_module='dining' then
    perform 1 from restaurant_reservation_requests b join restaurants r
      on (b.hotel_id,b.restaurant_id)=(r.hotel_id,r.id)
      where b.id=p_id and is_active_partner_user(r.partner_id) and hotel_has_module(r.hotel_id,'dining')
      for update of b for share of r;
    if not found then raise insufficient_privilege; end if;
    if prior is null then
      select confirmation_status,confirmation_note into original_status,original_note
        from restaurant_reservation_requests where id=p_id;
      select updated_at into stamp from partner_respond_to_reservation(p_id,case when p_accept then 'confirmed' else 'declined' end,p_note);
    else
      update restaurant_reservation_requests set confirmation_status=original_status,confirmation_note=original_note
        where id=p_id and updated_at=prior and confirmation_status in ('confirmed','declined') returning updated_at into stamp;
    end if;
  elsif p_module='experiences' then
    perform 1 from experience_reservation_requests r join experiences e
      on (r.hotel_id,r.experience_id)=(e.hotel_id,e.id)
      where r.id=p_id and is_active_partner_user(e.partner_id) and hotel_has_module(e.hotel_id,'experiences')
      for update of r for share of e;
    if not found then raise insufficient_privilege; end if;
    if prior is null then
      select updated_at into stamp from confirm_experience_reservation(p_id,case when p_accept then 'confirmed' else 'declined' end);
    else
      update experience_reservation_requests set confirmation_status='pending'
        where id=p_id and updated_at=prior and confirmation_status in ('confirmed','declined') returning updated_at into stamp;
    end if;
  elsif p_module='specials' then
    perform 1 from special_orders o join specials s on (o.hotel_id,o.special_id)=(s.hotel_id,s.id)
      where o.id=p_id and is_active_partner_user(s.partner_id) and hotel_has_module(s.hotel_id,'specials')
      for update of o for share of s;
    if not found then raise insufficient_privilege; end if;
    update special_orders set
      status=case when prior is not null then 'requested' when p_accept then 'in_progress' else 'cancelled' end,
      accepted_at=case when prior is null and p_accept then now() end
    where id=p_id and ((prior is null and status='requested') or
      (updated_at=prior and status in ('cancelled','in_progress'))) returning updated_at into stamp;
  end if;
  if stamp is null then raise exception 'already_decided'; end if;
  if prior is null then
    insert into partner_last_decision(actor,module,request,changed,expires,previous_status,previous_note)
      values(auth.uid(),p_module,p_id,stamp,now()+interval '30 seconds',original_status,original_note)
      on conflict(actor) do update set token=excluded.token,module=excluded.module,request=excluded.request,
        previous_status=excluded.previous_status,previous_note=excluded.previous_note,
        changed=excluded.changed,expires=excluded.expires returning token into result;
  end if;
  return result;
end $$;

revoke all on function partner_catalog(),partner_requests(),partner_decide(text,uuid,boolean,uuid,text) from public, anon;
grant execute on function partner_catalog(),partner_requests(),partner_decide(text,uuid,boolean,uuid,text) to authenticated;

-- Signal changes without publishing orders or commercial notes to partners.
create table partner_refresh(partner uuid primary key references service_partners on delete cascade, revision uuid not null);
alter table partner_refresh enable row level security;
revoke all on partner_refresh from public,anon,authenticated;
grant select on partner_refresh to authenticated;
create policy own_refresh on partner_refresh for select to authenticated using(is_active_partner_user(partner));
alter publication supabase_realtime add table partner_refresh;
create function notify_partner_refresh() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  ids uuid[];
begin
  if tg_table_name='special_orders' then
    select array_agg(partner_id) into ids from specials where id in (old.special_id,new.special_id);
  elsif tg_table_name='experience_reservation_requests' then
    select array_agg(partner_id) into ids from experiences where id in (old.experience_id,new.experience_id);
  elsif tg_table_name='service_partner_terms' then
    ids:=array[old.service_partner_id,new.service_partner_id];
  else
    ids:=array[old.partner_id,new.partner_id];
  end if;
  insert into partner_refresh select partner,gen_random_uuid() from (select distinct unnest(ids) partner) p where partner is not null
    on conflict(partner) do update set revision=excluded.revision;
  return null;
end $$;
revoke all on function notify_partner_refresh() from public,anon,authenticated;
do $$ declare rel text;
begin
  foreach rel in array array['special_orders','experience_reservation_requests','specials','experiences','restaurants','service_partner_terms'] loop
    execute format('create trigger notify_partner after insert or update or delete on %I for each row execute function notify_partner_refresh()',rel);
  end loop;
end $$;
-- Give Specials managers only the directory fields needed by the picker.
create function special_partner_options(p_hotel uuid) returns table(id uuid,name text)
language sql stable security definer set search_path=public,pg_temp as $$
  select s.id,s.name from service_partners s
  where has_permission(legacy_hotel_property_id(p_hotel),'specials.manage')
    and hotel_has_module(p_hotel,'specials') and s.kind<>'taxi_company'
  order by s.name
$$;
revoke all on function special_partner_options(uuid) from public,anon;
grant execute on function special_partner_options(uuid) to authenticated;
commit;
