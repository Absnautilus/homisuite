-- Same online-payment mechanism just shipped for Transfer
-- (20261231100000_transfer_online_payments.sql), now for Experiences and
-- Specials: service_partners.payment_mode/stripe_connect_*/
-- external_payment_link_url already generalizes across every partner kind,
-- so no schema change needed there. What's new here is per-booking payment
-- tracking on the two reservation tables themselves, mirroring
-- transfers' own payment_status/payment_method/paid_at/marked_paid_by/
-- online_payment_* columns exactly.
--
-- Unlike Transfer, these two modules are already handled by hotel staff
-- and partners through a UNIFIED cross-module dispatcher
-- (partner_requests()/partner_decide(), 20261220121000_partner_services.sql)
-- rather than one RPC per module -- so the payment-marking RPC here
-- follows that same established shape (partner_set_item_payment(p_module,
-- ...)) instead of two separate copies of partner_set_transfer_payment.
-- Transfer's own dedicated RPC is untouched: it predates this pattern and
-- TransfersPanel.tsx already depends on its exact shape.
--
-- Also unlike Transfer, there is no public anonymous tracking link for
-- these two -- a guest only ever sees their own reservations through their
-- authenticated stay session (list_my_experience_reservations/
-- list_my_special_orders, both already `setof <table>`), so no RPC
-- signature change is needed there either: the new columns just show up.
begin;

alter table experience_reservation_requests
  add column payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  add column payment_method text check (payment_method is null or payment_method in ('cash', 'card_pos', 'online')),
  add column paid_at timestamptz,
  add column marked_paid_by uuid references auth.users(id) on delete set null,
  add column online_payment_provider text,
  add column online_payment_reference text,
  add column online_payment_status text check (online_payment_status is null or online_payment_status in ('pending', 'succeeded', 'failed', 'refunded')),
  add column payment_link_url text;

create unique index experience_reservation_requests_online_payment_reference_key on experience_reservation_requests (online_payment_provider, online_payment_reference)
  where online_payment_reference is not null;

alter table special_orders
  add column payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  add column payment_method text check (payment_method is null or payment_method in ('cash', 'card_pos', 'online')),
  add column paid_at timestamptz,
  add column marked_paid_by uuid references auth.users(id) on delete set null,
  add column online_payment_provider text,
  add column online_payment_reference text,
  add column online_payment_status text check (online_payment_status is null or online_payment_status in ('pending', 'succeeded', 'failed', 'refunded')),
  add column payment_link_url text;

create unique index special_orders_online_payment_reference_key on special_orders (online_payment_provider, online_payment_reference)
  where online_payment_reference is not null;

-- ---------------------------------------------------------------------------
-- compute_experience_commission / compute_special_commission: scalar
-- helpers for create-item-payment-session, same role
-- compute_transfer_commission plays for Transfer -- reproduce
-- partner_statement()'s own gross/commission formula for one booking at a
-- time, keyed only by service_partner_terms (neither module has a
-- per-item commission override table the way transfer_routes does for
-- Transfer).
-- ---------------------------------------------------------------------------
create function compute_experience_commission(p_reservation_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when t.commission_rate is null then null
    when t.commission_type = 'percentage' then round(
      (r.unit_price * (case when r.accepted_quote #>> '{tier,mode}' = 'group' then 1 else r.party_size end)
        - coalesce(r.discount_amount, 0) + coalesce(r.surcharge_amount, 0)) * t.commission_rate / 100, 2)
    when t.commission_basis = 'per_guest' then round(t.commission_rate * r.party_size, 2)
    else round(t.commission_rate, 2)
  end
  from experience_reservation_requests r
  join experiences e on e.id = r.experience_id
  left join service_partner_terms t on t.hotel_id = r.hotel_id and t.service_partner_id = e.partner_id
    and t.commercial_agreement = 'partner_commission' and t.active
  where r.id = p_reservation_id;
$$;

revoke all on function compute_experience_commission(uuid) from public, anon, authenticated;
grant execute on function compute_experience_commission(uuid) to service_role;

create function compute_special_commission(p_order_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when t.commission_rate is null then null
    when t.commission_type = 'percentage' then round(
      (o.unit_price * coalesce(o.quantity, 1) - coalesce(o.discount_amount, 0) + coalesce(o.surcharge_amount, 0)) * t.commission_rate / 100, 2)
    when t.commission_basis = 'per_guest' then round(t.commission_rate * coalesce(o.quantity, 1), 2)
    else round(t.commission_rate, 2)
  end
  from special_orders o
  join specials s on s.id = o.special_id
  left join service_partner_terms t on t.hotel_id = o.hotel_id and t.service_partner_id = s.partner_id
    and t.commercial_agreement = 'partner_commission' and t.active
  where o.id = p_order_id;
$$;

revoke all on function compute_special_commission(uuid) from public, anon, authenticated;
grant execute on function compute_special_commission(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- partner_set_item_payment: the manual cash/POS/online-link-confirmed
-- marking path for these two modules, in the dispatcher shape
-- partner_decide() already established (p_module, p_id) rather than one
-- function per module. Same ownership/guard rules as
-- partner_set_transfer_payment: only an active partner user of the
-- booking's own partner, and never overwrites a payment the webhook has
-- already confirmed.
-- ---------------------------------------------------------------------------
create function partner_set_item_payment(p_module text, p_id uuid, p_paid boolean, p_method text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_partner_id uuid;
  v_online_status text;
begin
  if p_module not in ('experiences', 'specials') then
    raise exception 'invalid_module' using errcode = '22023';
  end if;
  if p_paid and (p_method is null or p_method not in ('cash', 'card_pos', 'online')) then
    raise exception 'invalid_payment_method' using errcode = '22023';
  end if;

  if p_module = 'experiences' then
    select e.partner_id, r.online_payment_status into v_partner_id, v_online_status
    from experience_reservation_requests r join experiences e on e.id = r.experience_id
    where r.id = p_id;
  else
    select s.partner_id, o.online_payment_status into v_partner_id, v_online_status
    from special_orders o join specials s on s.id = o.special_id
    where o.id = p_id;
  end if;

  if v_partner_id is null then
    raise exception 'item_not_found' using errcode = '22023';
  end if;
  if v_online_status = 'succeeded' then
    raise exception 'payment_already_confirmed_online' using errcode = '22023';
  end if;
  if not is_active_partner_user(v_partner_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_module = 'experiences' then
    update experience_reservation_requests set
      payment_status = case when p_paid then 'paid' else 'unpaid' end,
      payment_method = case when p_paid then p_method else null end,
      paid_at = case when p_paid then now() else null end,
      marked_paid_by = case when p_paid then auth.uid() else null end
    where id = p_id;
  else
    update special_orders set
      payment_status = case when p_paid then 'paid' else 'unpaid' end,
      payment_method = case when p_paid then p_method else null end,
      paid_at = case when p_paid then now() else null end,
      marked_paid_by = case when p_paid then auth.uid() else null end
    where id = p_id;
  end if;
end;
$$;

revoke all on function partner_set_item_payment(text, uuid, boolean, text) from public;
grant execute on function partner_set_item_payment(text, uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- record_item_online_payment: the Experiences/Specials counterpart to
-- record_transfer_online_payment -- written only by stripe-webhook (service
-- role), never by a client.
-- ---------------------------------------------------------------------------
create function record_item_online_payment(p_module text, p_id uuid, p_provider text, p_reference text, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_module not in ('experiences', 'specials') then
    raise exception 'invalid_module' using errcode = '22023';
  end if;
  if p_status not in ('pending', 'succeeded', 'failed', 'refunded') then
    raise exception 'invalid_online_payment_status' using errcode = '22023';
  end if;

  if p_module = 'experiences' then
    update experience_reservation_requests set
      online_payment_provider = p_provider,
      online_payment_reference = p_reference,
      online_payment_status = p_status,
      payment_status = case when p_status = 'succeeded' then 'paid' else payment_status end,
      payment_method = case when p_status = 'succeeded' then 'online' else payment_method end,
      paid_at = case when p_status = 'succeeded' and payment_status <> 'paid' then now() else paid_at end
    where id = p_id;
  else
    update special_orders set
      online_payment_provider = p_provider,
      online_payment_reference = p_reference,
      online_payment_status = p_status,
      payment_status = case when p_status = 'succeeded' then 'paid' else payment_status end,
      payment_method = case when p_status = 'succeeded' then 'online' else payment_method end,
      paid_at = case when p_status = 'succeeded' and payment_status <> 'paid' then now() else paid_at end
    where id = p_id;
  end if;

  if not found then
    raise exception 'item_not_found' using errcode = '22023';
  end if;
end;
$$;

revoke all on function record_item_online_payment(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function record_item_online_payment(text, uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- partner_statement(): same reasoning as the Transfer branch already
-- excludes -- a booking already settled automatically by Stripe Connect
-- must not also show up here, or the commission gets collected twice.
-- ---------------------------------------------------------------------------
create or replace function public.partner_statement() returns table(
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
     and r.online_payment_status is distinct from 'succeeded'
   union all
   select 'specials',r.id,r.hotel_id,coalesce(r.requested_date,r.completed_at::date),coalesce(r.quantity,1),
     r.unit_price*coalesce(r.quantity,1)-coalesce(r.discount_amount,0)+coalesce(r.surcharge_amount,0),null,s.partner_id
   from special_orders r join specials s on s.id=r.special_id and s.hotel_id=r.hotel_id
   join viewer v on v.pid=s.partner_id where r.status='completed'
     and r.online_payment_status is distinct from 'succeeded'
   union all
   select 'transfers',r.id,r.hotel_id,r.transfer_date,r.pax,r.price,r.route_id,r.taxi_company_id
   from transfers r join viewer v on v.pid=r.taxi_company_id
   where r.status='completed' and r.online_payment_status is distinct from 'succeeded'
 ), rates as (
   select e.*,h.name hotel,coalesce(r.commission_type,t.commission_type) method,
     coalesce(r.commission_basis,t.commission_basis) basis,coalesce(r.commission_rate,t.commission_rate) rate
   from eligible e join hotels h on h.id=e.hotel_id
   left join transfer_routes r on r.id=e.route_id and r.hotel_id=e.hotel_id
   left join service_partner_terms t on t.hotel_id=e.hotel_id and t.service_partner_id=e.partner_id
     and t.commercial_agreement='partner_commission' and t.active
   where hotel_has_module(e.hotel_id,e.module) and coalesce(r.commission_rate,t.commission_rate) is not null
     and not exists(select from partner_receipts p where (p.module,p.booking)=(e.module,e.booking))
 )
 select a.module,a.booking,a.hotel,a.day,round(case when a.method='percentage' then a.gross*a.rate/100
   when a.basis='per_guest' then a.rate*a.qty else a.rate end,2),null::timestamptz,null::text from rates a
 union all select p.module,p.booking,p.hotel,p.day,p.amount,p.paid_at,p.reference
 from partner_receipts p join viewer v on v.pid=p.partner_id
 order by 4 desc nulls last
$$;

commit;
