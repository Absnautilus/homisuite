-- Recap prezzo + stato pagamento per i trasferimenti, visibile prima di
-- tutto all'autista (che oggi incassa in contanti/POS a bordo). Lo schema
-- lascia già spazio a un pagamento online futuro: online_payment_* resta
-- nullo finché non esiste un provider, e viene scritto solo dal webhook di
-- quel provider -- mai da partner_set_transfer_payment, che gestisce solo
-- i metodi "di persona" (contanti/POS).
alter table transfers
  add column payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  add column payment_method text check (payment_method is null or payment_method in ('cash', 'card_pos', 'online')),
  add column paid_at timestamptz,
  add column marked_paid_by uuid references auth.users(id) on delete set null,
  add column online_payment_provider text,
  add column online_payment_reference text,
  add column online_payment_status text check (online_payment_status is null or online_payment_status in ('pending', 'succeeded', 'failed', 'refunded'));

create unique index transfers_online_payment_reference_key on transfers (online_payment_provider, online_payment_reference)
  where online_payment_reference is not null;

-- Same ownership pattern as partner_update_trip_status: any active partner
-- user of the taxi company, except a driver-capability login can only
-- touch their own assigned transfer. p_paid=false undoes a mis-tap.
create or replace function partner_set_transfer_payment(p_transfer_id uuid, p_paid boolean, p_method text default null)
returns transfers
language plpgsql security definer set search_path = 'public'
as $$
declare
  v_taxi_company_id uuid;
  v_driver_id uuid;
  v_transfer transfers%rowtype;
begin
  if p_paid and (p_method is null or p_method not in ('cash', 'card_pos')) then
    raise exception 'invalid_payment_method' using errcode = '22023';
  end if;

  select taxi_company_id, driver_id into v_taxi_company_id, v_driver_id from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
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

grant execute on function partner_set_transfer_payment(uuid, boolean, text) to authenticated;
