begin;
-- Requests are submitted via RPC. Supabase default grants can otherwise leave direct anonymous table access.
revoke all on public.transfer_requests from anon;
create table public.partner_vehicles (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.service_partners(id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 80),
  seats integer not null check (seats between 1 and 500),
  active boolean not null default true
);
create unique index partner_vehicle_label on public.partner_vehicles(partner_id, lower(btrim(label)));
alter table public.partner_vehicles enable row level security;
revoke all on public.partner_vehicles from public, anon, authenticated;
grant select,insert(partner_id,label,seats),update(active) on public.partner_vehicles to authenticated;
create policy fleet_access on public.partner_vehicles for all to authenticated
  using (public.is_active_partner_user(partner_id))
  with check (public.is_active_partner_user(partner_id) and exists (
    select from public.service_partners p where p.id=partner_id and p.kind='taxi_company'
  ));

alter table public.transfers add column vehicle_id uuid references public.partner_vehicles(id) on delete set null;
create unique index transfer_vehicle_slot on public.transfers(vehicle_id,transfer_date,transfer_time)
  where vehicle_id is not null and status in ('assigned','in_progress');
create unique index transfer_vehicle_running on public.transfers(vehicle_id)
  where vehicle_id is not null and status='in_progress';

create function public.check_transfer_vehicle() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='UPDATE' and new.taxi_company_id is distinct from old.taxi_company_id then new.vehicle_id:=null; end if;
  -- The old driver-only endpoint and the trip start endpoint also pass through this guard.
  if new.driver_id is not null and new.status in ('assigned','in_progress') then
    perform 1 from public.transfer_drivers where id=new.driver_id and active
      and service_partner_id=new.taxi_company_id for update;
    if not found then raise exception 'driver_unavailable'; end if;
    if exists(select from public.transfers t where t.driver_id=new.driver_id and t.id<>new.id
      and t.status in ('assigned','in_progress') and (
        (t.transfer_date,t.transfer_time)=(new.transfer_date,new.transfer_time)
        or (new.status='in_progress' and t.status='in_progress')
      )) then raise exception 'driver_busy'; end if;
  end if;
  if new.vehicle_id is not null and new.status in ('assigned','in_progress') then
    perform 1 from public.partner_vehicles where id=new.vehicle_id and active
      and partner_id=new.taxi_company_id and seats>=new.pax for share;
    if not found then raise exception 'vehicle_unavailable'; end if;
  end if;
  return new;
end $$;
revoke all on function public.check_transfer_vehicle() from public,anon,authenticated;
create trigger check_transfer_vehicle before insert or update of vehicle_id,driver_id,taxi_company_id,pax,status,transfer_date,transfer_time
on public.transfers for each row execute function public.check_transfer_vehicle();

create function public.check_vehicle_pause() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not new.active and exists(select from public.transfers where vehicle_id=new.id and status in ('assigned','in_progress'))
  then raise exception 'vehicle_in_use'; end if;
  return new;
end $$;
revoke all on function public.check_vehicle_pause() from public,anon,authenticated;
create trigger check_vehicle_pause before update of active on public.partner_vehicles
for each row execute function public.check_vehicle_pause();

create function public.partner_dispatch(p_transfer uuid,p_driver uuid,p_vehicle uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare company uuid;
begin
  select taxi_company_id into company from public.transfers where id=p_transfer
    and public.is_active_partner_user(taxi_company_id) and status in ('confirmed','assigned') for update;
  if company is null then raise exception 'invalid_transfer'; end if;
  perform 1 from public.transfer_drivers where id=p_driver and service_partner_id=company and active for update;
  if not found then raise exception 'invalid_driver'; end if;
  update public.transfers set driver_id=p_driver,vehicle_id=p_vehicle,status='assigned' where id=p_transfer;
end $$;
revoke all on function public.partner_dispatch(uuid,uuid,uuid) from public,anon;
grant execute on function public.partner_dispatch(uuid,uuid,uuid) to authenticated;

create function public.partner_route_prices() returns table(
  id uuid,hotel text,point text,mode text,tiers jsonb,rate numeric,method text,basis text
) language sql stable security definer set search_path=public,pg_temp as $$
 select r.id,h.name,r.point_label,r.transfer_mode,r.price_tiers,
   coalesce(r.commission_rate, case when t.commercial_agreement='partner_commission' then t.commission_rate end),coalesce(r.commission_type, case when t.commercial_agreement='partner_commission' then t.commission_type end),
   coalesce(r.commission_basis, case when t.commercial_agreement='partner_commission' then t.commission_basis end)
 from public.transfer_routes r join public.hotels h on h.id=r.hotel_id
 join public.service_partner_terms t on t.hotel_id=r.hotel_id
   and t.service_partner_id=r.default_taxi_company_id and t.active
 where r.active and public.is_active_partner_user(r.default_taxi_company_id)
   and public.hotel_has_module(r.hotel_id,'transfers')
 order by h.name,r.point_label
$$;
revoke all on function public.partner_route_prices() from public,anon;
grant execute on function public.partner_route_prices() to authenticated;
commit;
