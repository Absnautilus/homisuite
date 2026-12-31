-- Per-item commission override for Experiences and Specials, mirroring
-- transfer_routes' own override of service_partner_terms exactly
-- (20261208120000_transfers_baggage_commission_staff_requests.sql):
-- nullable columns, null means "use the partner's general agreement"
-- (service_partner_terms, set in Impostazioni). Dining needs no equivalent
-- -- a restaurant partner maps 1:1 to one restaurants row per hotel today
-- (enforced by convention, confirmed empirically), so its
-- service_partner_terms row already IS the specific agreement; there is no
-- second, more specific thing to override it with. Experiences and
-- Specials are different: one partner (an experience operator, a local
-- shop) can run several distinct catalog items at the same hotel, each
-- worth its own commission term -- a cooking class and a private tour from
-- the same operator need not pay the same rate.
begin;

alter table experiences
  add column commission_type text check (commission_type is null or commission_type in ('percentage', 'fixed_amount')),
  add column commission_basis text check (commission_basis is null or commission_basis in ('per_guest', 'total')),
  add column commission_rate numeric check (commission_rate is null or commission_rate >= 0);

alter table specials
  add column commission_type text check (commission_type is null or commission_type in ('percentage', 'fixed_amount')),
  add column commission_basis text check (commission_basis is null or commission_basis in ('per_guest', 'total')),
  add column commission_rate numeric check (commission_rate is null or commission_rate >= 0);

comment on column experiences.commission_rate is 'Per-item override of service_partner_terms.commission_rate. Null means use the partner''s general agreement for this hotel.';
comment on column specials.commission_rate is 'Per-item override of service_partner_terms.commission_rate. Null means use the partner''s general agreement for this hotel.';

-- compute_experience_commission / compute_special_commission
-- (20261231110000_experiences_specials_online_payments.sql): now coalesce
-- the item's own override first, same precedence
-- compute_transfer_commission already gives transfer_routes over
-- service_partner_terms.
create or replace function compute_experience_commission(p_reservation_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(e.commission_rate, t.commission_rate) is null then null
    when coalesce(e.commission_type, t.commission_type) = 'percentage' then round(
      (r.unit_price * (case when r.accepted_quote #>> '{tier,mode}' = 'group' then 1 else r.party_size end)
        - coalesce(r.discount_amount, 0) + coalesce(r.surcharge_amount, 0)) * coalesce(e.commission_rate, t.commission_rate) / 100, 2)
    when coalesce(e.commission_basis, t.commission_basis) = 'per_guest' then round(coalesce(e.commission_rate, t.commission_rate) * r.party_size, 2)
    else round(coalesce(e.commission_rate, t.commission_rate), 2)
  end
  from experience_reservation_requests r
  join experiences e on e.id = r.experience_id
  left join service_partner_terms t on t.hotel_id = r.hotel_id and t.service_partner_id = e.partner_id
    and t.commercial_agreement = 'partner_commission' and t.active
  where r.id = p_reservation_id;
$$;

create or replace function compute_special_commission(p_order_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(s.commission_rate, t.commission_rate) is null then null
    when coalesce(s.commission_type, t.commission_type) = 'percentage' then round(
      (o.unit_price * coalesce(o.quantity, 1) - coalesce(o.discount_amount, 0) + coalesce(o.surcharge_amount, 0)) * coalesce(s.commission_rate, t.commission_rate) / 100, 2)
    when coalesce(s.commission_basis, t.commission_basis) = 'per_guest' then round(coalesce(s.commission_rate, t.commission_rate) * coalesce(o.quantity, 1), 2)
    else round(coalesce(s.commission_rate, t.commission_rate), 2)
  end
  from special_orders o
  join specials s on s.id = o.special_id
  left join service_partner_terms t on t.hotel_id = o.hotel_id and t.service_partner_id = s.partner_id
    and t.commercial_agreement = 'partner_commission' and t.active
  where o.id = p_order_id;
$$;

-- partner_statement()'s own 'rates' CTE (20261220130000_partner_statements.sql):
-- today only the transfers branch of 'eligible' carries an item id
-- (route_id) to join a per-item override against, so dining/experiences/
-- specials silently fall back to the general agreement even where an
-- override now exists. Generalize: 'eligible' carries a single item_id
-- (route_id for transfers, experience_id for experiences, special_id for
-- specials, null for dining -- same "no override" case as before), and
-- 'rates' joins whichever one-of-three table applies for that module.
drop function if exists public.partner_statement();
create function public.partner_statement() returns table(
 module text, booking uuid, hotel text, day date, amount numeric, paid_at timestamptz, reference text
) language sql stable security definer set search_path=public,pg_temp as $$
 with viewer as (
   select service_partner_id pid from service_partner_users
   where auth_user_id=auth.uid() and active and partner_capability(service_partner_id) in ('manager','accounts')
 ), eligible as (
   select 'dining' module,r.id booking,r.hotel_id,r.reservation_date as day,r.party_size qty,
     null::numeric gross,null::uuid item_id,s.partner_id
   from restaurant_reservation_requests r join restaurants s on s.id=r.restaurant_id and s.hotel_id=r.hotel_id
   join viewer v on v.pid=s.partner_id
   where r.confirmation_status='confirmed' and r.attendance_status='arrived'
   union all
   select 'experiences',r.id,r.hotel_id,r.reservation_date,r.party_size,
     r.unit_price*case when r.accepted_quote#>>'{tier,mode}'='group' then 1 else r.party_size end
     -coalesce(r.discount_amount,0)+coalesce(r.surcharge_amount,0),r.experience_id,e.partner_id
   from experience_reservation_requests r join experiences e on e.id=r.experience_id and e.hotel_id=r.hotel_id
   join viewer v on v.pid=e.partner_id where r.confirmation_status='confirmed' and r.completed_at is not null
   union all
   select 'specials',r.id,r.hotel_id,coalesce(r.requested_date,r.completed_at::date),coalesce(r.quantity,1),
     r.unit_price*coalesce(r.quantity,1)-coalesce(r.discount_amount,0)+coalesce(r.surcharge_amount,0),r.special_id,s.partner_id
   from special_orders r join specials s on s.id=r.special_id and s.hotel_id=r.hotel_id
   join viewer v on v.pid=s.partner_id where r.status='completed'
   union all
   select 'transfers',r.id,r.hotel_id,r.transfer_date,r.pax,r.price,r.route_id,r.taxi_company_id
   from transfers r join viewer v on v.pid=r.taxi_company_id where r.status='completed'
 ), rates as (
   select e.*,h.name hotel,
     coalesce(tr.commission_type,ex.commission_type,sp.commission_type,t.commission_type) method,
     coalesce(tr.commission_basis,ex.commission_basis,sp.commission_basis,t.commission_basis) basis,
     coalesce(tr.commission_rate,ex.commission_rate,sp.commission_rate,t.commission_rate) rate
   from eligible e join hotels h on h.id=e.hotel_id
   left join transfer_routes tr on tr.id=e.item_id and e.module='transfers' and tr.hotel_id=e.hotel_id
   left join experiences ex on ex.id=e.item_id and e.module='experiences'
   left join specials sp on sp.id=e.item_id and e.module='specials'
   left join service_partner_terms t on t.hotel_id=e.hotel_id and t.service_partner_id=e.partner_id
     and t.commercial_agreement='partner_commission' and t.active
   where hotel_has_module(e.hotel_id,e.module)
     and coalesce(tr.commission_rate,ex.commission_rate,sp.commission_rate,t.commission_rate) is not null
     and not exists(select from partner_receipts p where (p.module,p.booking)=(e.module,e.booking))
 )
 select a.module,a.booking,a.hotel,a.day,round(case when a.method='percentage' then a.gross*a.rate/100
   when a.basis='per_guest' then a.rate*a.qty else a.rate end,2),null::timestamptz,null::text from rates a
 union all select p.module,p.booking,p.hotel,p.day,p.amount,p.paid_at,p.reference
 from partner_receipts p join viewer v on v.pid=p.partner_id
 order by 4 desc nulls last
$$;

revoke all on function public.partner_statement() from public,anon;
grant execute on function public.partner_statement() to authenticated;

commit;
