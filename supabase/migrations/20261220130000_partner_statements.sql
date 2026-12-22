begin;
-- A receipt records an external settlement, never initiates a payment.
create table public.partner_receipts (
 partner_id uuid not null references public.service_partners(id),
 module text not null, booking uuid not null, hotel text not null, day date,
 amount numeric(14,2) not null check(amount>0), paid_at timestamptz not null default now(),
 recorded_by uuid not null, reference text not null check(length(btrim(reference)) between 1 and 120),
 primary key(partner_id,module,booking)
);
alter table public.partner_receipts enable row level security;
revoke all on public.partner_receipts from public,anon,authenticated;

create function public.partner_statement() returns table(
 module text, booking uuid, hotel text, day date, amount numeric, paid_at timestamptz, reference text
) language sql stable security definer set search_path=public,pg_temp as $$
 with viewer as (
   select service_partner_id pid from service_partner_users
   where auth_user_id=auth.uid() and active and partner_capability(service_partner_id) in ('manager','accounts')
 ), eligible as (
   select 'dining' module,r.id booking,r.hotel_id,r.reservation_date as day,r.party_size qty,
     null::numeric gross,null::uuid route_id,s.partner_id
   from restaurant_reservation_requests r join restaurants s on s.id=r.restaurant_id and s.hotel_id=r.hotel_id
   join viewer v on v.pid=s.partner_id
   where r.confirmation_status='confirmed' and r.attendance_status='arrived'
   union all
   select 'experiences',r.id,r.hotel_id,r.reservation_date,r.party_size,
     r.unit_price*case when r.accepted_quote#>>'{tier,mode}'='group' then 1 else r.party_size end
     -coalesce(r.discount_amount,0)+coalesce(r.surcharge_amount,0),null,e.partner_id
   from experience_reservation_requests r join experiences e on e.id=r.experience_id and e.hotel_id=r.hotel_id
   join viewer v on v.pid=e.partner_id where r.confirmation_status='confirmed' and r.completed_at is not null
   union all
   select 'specials',r.id,r.hotel_id,coalesce(r.requested_date,r.completed_at::date),coalesce(r.quantity,1),
     r.unit_price*coalesce(r.quantity,1)-coalesce(r.discount_amount,0)+coalesce(r.surcharge_amount,0),null,s.partner_id
   from special_orders r join specials s on s.id=r.special_id and s.hotel_id=r.hotel_id
   join viewer v on v.pid=s.partner_id where r.status='completed'
   union all
   select 'transfers',r.id,r.hotel_id,r.transfer_date,r.pax,r.price,r.route_id,r.taxi_company_id
   from transfers r join viewer v on v.pid=r.taxi_company_id where r.status='completed'
 ), rates as (
   select e.*,h.name hotel,coalesce(r.commission_type,t.commission_type) method,
     coalesce(r.commission_basis,t.commission_basis) basis,coalesce(r.commission_rate,t.commission_rate) rate
   from eligible e join hotels h on h.id=e.hotel_id
   left join transfer_routes r on r.id=e.route_id and r.hotel_id=e.hotel_id
   left join service_partner_terms t on t.hotel_id=e.hotel_id and t.service_partner_id=e.partner_id
     and t.commercial_agreement='partner_commission' and t.active
   where hotel_has_module(e.hotel_id,e.module) and coalesce(r.commission_rate,t.commission_rate) is not null
     and not exists(select from partner_receipts p where (p.partner_id,p.module,p.booking)=(e.partner_id,e.module,e.booking))
 )
 select a.module,a.booking,a.hotel,a.day,round(case when a.method='percentage' then a.gross*a.rate/100
   when a.basis='per_guest' then a.rate*a.qty else a.rate end,2),null::timestamptz,null::text from rates a
 union all select p.module,p.booking,p.hotel,p.day,p.amount,p.paid_at,p.reference
 from partner_receipts p join viewer v on v.pid=p.partner_id
 order by 4 desc nulls last
$$;
create function public.partner_record_receipt(p_module text,p_booking uuid,p_expected numeric,p_reference text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare pid uuid;
begin
 select service_partner_id into pid from service_partner_users where auth_user_id=auth.uid() and active
 and partner_capability(service_partner_id) in ('manager','accounts') for share;
 if pid is null then raise exception 'forbidden' using errcode='42501';end if;
 insert into partner_receipts(partner_id,module,booking,hotel,day,amount,recorded_by,reference)
 select pid,s.module,s.booking,s.hotel,s.day,s.amount,auth.uid(),btrim(p_reference)
 from partner_statement() s where s.module=p_module and s.booking=p_booking and s.paid_at is null
 and s.amount=p_expected and s.amount>0;
 if not found then raise exception 'statement_changed';end if;
end $$;
revoke all on function public.partner_statement(),public.partner_record_receipt(text,uuid,numeric,text) from public,anon;
grant execute on function public.partner_statement(),public.partner_record_receipt(text,uuid,numeric,text) to authenticated;
commit;
