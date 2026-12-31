-- Fase 5 (Homisuite Roadmap) follow-up -- l'ospite paga online in anticipo;
-- ogni compagnia taxi sceglie una delle due modalità di incasso:
--
--  - stripe_connect: Homisuite crea una Checkout Session con
--    application_fee_amount + transfer_data.destination (destination
--    charge) sull'account Connect della compagnia. Stripe divide
--    l'incasso da sola al momento del pagamento -- queste corse non
--    passano più dal Rendiconto (vedi la modifica a partner_statement più
--    sotto).
--  - external_link: la compagnia gestisce un proprio link di incasso
--    (Payment Link di un suo account Stripe separato, SumUp, PayPal, una
--    pagina con l'IBAN...). Homisuite mostra solo il link e non tocca mai
--    il denaro; la commissione resta da conciliare nel Rendiconto come
--    oggi, confermata a mano dallo staff/partner.
--
-- Le tre colonne stripe_connect_* booleane rispecchiano 1:1 i campi che
-- Stripe stessa manda nel webhook account.updated (charges_enabled,
-- payouts_enabled, details_submitted) -- mai una nostra interpretazione,
-- così non può disallinearsi dalla verità di Stripe.
--
-- transfers.online_payment_provider/reference/status esistevano già
-- (20261230180000), riservati "in previsione di un pagamento online
-- futuro": questa migration è quel futuro. Resta vero quanto quella
-- migration già diceva -- online_payment_status è scritto solo dal
-- webhook del provider, mai da partner_set_transfer_payment.
begin;

alter table service_partners
  add column payment_mode text not null default 'cash_only'
    check (payment_mode in ('cash_only', 'stripe_connect', 'external_link')),
  add column stripe_connect_account_id text,
  add column stripe_connect_charges_enabled boolean not null default false,
  add column stripe_connect_payouts_enabled boolean not null default false,
  add column stripe_connect_details_submitted boolean not null default false,
  add column external_payment_link_url text;

comment on column service_partners.payment_mode is 'Come questa compagnia (kind=taxi_company) incassa i pagamenti online degli ospiti: cash_only (nessun "Paga ora" mostrato), stripe_connect (split automatico via Connect) o external_link (link gestito dalla compagnia, riconciliazione manuale nel Rendiconto).';
comment on column service_partners.stripe_connect_account_id is 'Id dell''account Connect Stripe (acct_...) di questa compagnia, creato una sola volta.';
comment on column service_partners.stripe_connect_charges_enabled is 'Specchio del campo Stripe charges_enabled dell''account Connect -- aggiornato solo dal webhook account.updated.';
comment on column service_partners.stripe_connect_payouts_enabled is 'Specchio del campo Stripe payouts_enabled -- aggiornato solo dal webhook account.updated.';
comment on column service_partners.stripe_connect_details_submitted is 'Specchio del campo Stripe details_submitted (onboarding completato) -- aggiornato solo dal webhook account.updated.';
comment on column service_partners.external_payment_link_url is 'Link di incasso predefinito per payment_mode=''external_link'' (Payment Link di un account Stripe separato, SumUp, PayPal, pagina con IBAN...).';

alter table transfers add column payment_link_url text;
comment on column transfers.payment_link_url is 'Link di pagamento mostrato all''ospite per QUESTO trasferimento: la Checkout Session generata al volo (stripe_connect) oppure una copia di service_partners.external_payment_link_url, eventualmente sovrascritta per questo trasferimento (external_link).';

-- ---------------------------------------------------------------------------
-- partner_set_payment_mode: la compagnia sceglie la propria modalità di
-- incasso -- self-service, non una scelta dell'hotel (lo stesso schema di
-- ownership di partner_set_capability: solo un manager della compagnia
-- stessa). stripe_connect può essere scelto solo quando l'onboarding è
-- già completo (charges_enabled), così non si "attiva" una modalità che
-- non può ancora incassare nulla.
-- ---------------------------------------------------------------------------
create function partner_set_payment_mode(
  p_service_partner_id uuid,
  p_payment_mode text,
  p_external_payment_link_url text default null
) returns service_partners
language plpgsql security definer set search_path = public as $$
declare
  v_partner service_partners%rowtype;
begin
  if p_payment_mode not in ('cash_only', 'stripe_connect', 'external_link') then
    raise exception 'invalid_payment_mode' using errcode = '22023';
  end if;

  if not is_active_partner_user(p_service_partner_id) or partner_capability(p_service_partner_id) <> 'manager' then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select * into v_partner from service_partners where id = p_service_partner_id and kind = 'taxi_company';
  if v_partner.id is null then
    raise exception 'taxi_company_not_found' using errcode = '22023';
  end if;

  if p_payment_mode = 'stripe_connect' and not v_partner.stripe_connect_charges_enabled then
    raise exception 'stripe_connect_not_ready' using errcode = '22023';
  end if;

  update service_partners set
    payment_mode = p_payment_mode,
    external_payment_link_url = case
      when p_payment_mode = 'external_link' then coalesce(p_external_payment_link_url, external_payment_link_url)
      else external_payment_link_url
    end
  where id = p_service_partner_id
  returning * into v_partner;

  return v_partner;
end;
$$;

revoke all on function partner_set_payment_mode(uuid, text, text) from public;
grant execute on function partner_set_payment_mode(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- record_transfer_online_payment: scritta SOLO dall'Edge Function
-- stripe-webhook (chiamata col service role, mai da un client). Nessun
-- controllo auth.uid() -- la verifica di autenticità è la firma Stripe,
-- validata nell'Edge Function prima di chiamare questa funzione.
-- ---------------------------------------------------------------------------
create function record_transfer_online_payment(
  p_transfer_id uuid,
  p_provider text,
  p_reference text,
  p_status text
) returns transfers
language plpgsql security definer set search_path = public as $$
declare
  v_transfer transfers%rowtype;
begin
  if p_status not in ('pending', 'succeeded', 'failed', 'refunded') then
    raise exception 'invalid_online_payment_status' using errcode = '22023';
  end if;

  update transfers set
    online_payment_provider = p_provider,
    online_payment_reference = p_reference,
    online_payment_status = p_status,
    payment_status = case when p_status = 'succeeded' then 'paid' else payment_status end,
    payment_method = case when p_status = 'succeeded' then 'online' else payment_method end,
    paid_at = case when p_status = 'succeeded' and payment_status <> 'paid' then now() else paid_at end
  where id = p_transfer_id
  returning * into v_transfer;

  if v_transfer.id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  return v_transfer;
end;
$$;

revoke all on function record_transfer_online_payment(uuid, text, text, text) from public, anon, authenticated;
grant execute on function record_transfer_online_payment(uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- partner_set_transfer_payment: ora accetta anche 'online' come metodo (la
-- conferma manuale di un pagamento in modalità external_link). Blocca
-- qualunque modifica manuale su un trasferimento che il webhook Stripe ha
-- già confermato (online_payment_status='succeeded') -- quella riga non è
-- più sua da toccare.
-- ---------------------------------------------------------------------------
create or replace function partner_set_transfer_payment(p_transfer_id uuid, p_paid boolean, p_method text default null)
returns transfers
language plpgsql security definer set search_path = 'public'
as $$
declare
  v_taxi_company_id uuid;
  v_driver_id uuid;
  v_online_status text;
  v_transfer transfers%rowtype;
begin
  if p_paid and (p_method is null or p_method not in ('cash', 'card_pos', 'online')) then
    raise exception 'invalid_payment_method' using errcode = '22023';
  end if;

  select taxi_company_id, driver_id, online_payment_status
    into v_taxi_company_id, v_driver_id, v_online_status
    from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if v_online_status = 'succeeded' then
    raise exception 'payment_already_confirmed_online' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_taxi_company_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if partner_capability(v_taxi_company_id) = 'driver' and not partner_is_my_assigned_driver(v_driver_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update transfers set
    payment_status = case when p_paid then 'paid' else 'unpaid' end,
    payment_method = case when p_paid then p_method else null end,
    paid_at = case when p_paid then now() else null end,
    marked_paid_by = case when p_paid then auth.uid() else null end
  where id = p_transfer_id
  returning * into v_transfer;

  return v_transfer;
end;
$$;

-- ---------------------------------------------------------------------------
-- get_transfer_tracking: espone anche prezzo e stato pagamento (prima non
-- ne esponeva nessuno -- la pagina di tracciamento non poteva mostrare un
-- incasso reale) più il link di pagamento e la modalità di incasso della
-- compagnia, così guest.homisuite sa se mostrare affatto "Paga ora".
-- ---------------------------------------------------------------------------
drop function if exists get_transfer_tracking(uuid);
create function get_transfer_tracking(p_transfer_id uuid) returns table(
  status text,
  guest_first_name text,
  guest_last_name text,
  pax int,
  transfer_date date,
  transfer_time time,
  direction text,
  route_from text,
  route_to text,
  hotel_name text,
  driver_name text,
  driver_phone text,
  driver_vehicle_info text,
  trip_started_at timestamptz,
  trip_completed_at timestamptz,
  price numeric,
  payment_status text,
  payment_method text,
  payment_link_url text,
  taxi_company_payment_mode text
)
language sql stable security definer set search_path = public as $$
  select
    t.status, t.guest_first_name, t.guest_last_name, t.pax, t.transfer_date, t.transfer_time,
    t.direction, t.route_from, t.route_to, h.name,
    d.name, d.phone, d.vehicle_info,
    t.trip_started_at, t.trip_completed_at,
    t.price, t.payment_status, t.payment_method, t.payment_link_url,
    sp.payment_mode
  from transfers t
  join hotels h on h.id = t.hotel_id
  left join transfer_drivers d on d.id = t.driver_id
  left join service_partners sp on sp.id = t.taxi_company_id
  where t.id = p_transfer_id;
$$;

-- ---------------------------------------------------------------------------
-- partner_statement(): un trasferimento già saldato automaticamente da
-- Stripe Connect (online_payment_status='succeeded') non deve comparire
-- più nel Rendiconto -- la commissione è già stata trattenuta da Stripe al
-- momento del pagamento, farla ricomparire qui la farebbe pagare due
-- volte. Un trasferimento in modalità external_link, confermato a mano
-- (payment_method='online' ma online_payment_status resta null, come
-- scritto sopra), continua a comparire esattamente come oggi.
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
   union all
   select 'specials',r.id,r.hotel_id,coalesce(r.requested_date,r.completed_at::date),coalesce(r.quantity,1),
     r.unit_price*coalesce(r.quantity,1)-coalesce(r.discount_amount,0)+coalesce(r.surcharge_amount,0),null,s.partner_id
   from special_orders r join specials s on s.id=r.special_id and s.hotel_id=r.hotel_id
   join viewer v on v.pid=s.partner_id where r.status='completed'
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
