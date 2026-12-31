-- Piccolo helper scalare per create-transfer-payment-session: calcola la
-- commissione (in euro) di UN trasferimento con la STESSA formula già
-- usata dentro partner_statement()'s CTE 'rates' (commission_type/basis/
-- rate: override di transfer_routes, altrimenti default di
-- service_partner_terms). Le due vanno tenute allineate a mano se la
-- formula cambia -- qui serve un valore scalare per un singolo
-- trasferimento al momento del checkout, non un insieme di righe da
-- conciliare, quindi non condivide la CTE invece di complicarla.
create function compute_transfer_commission(p_transfer_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(r.commission_rate, t.commission_rate) is null then null
    when coalesce(r.commission_type, t.commission_type) = 'percentage'
      then round(tr.price * coalesce(r.commission_rate, t.commission_rate) / 100, 2)
    when coalesce(r.commission_basis, t.commission_basis) = 'per_guest'
      then round(coalesce(r.commission_rate, t.commission_rate) * tr.pax, 2)
    else round(coalesce(r.commission_rate, t.commission_rate), 2)
  end
  from transfers tr
  left join transfer_routes r on r.id = tr.route_id and r.hotel_id = tr.hotel_id
  left join service_partner_terms t on t.hotel_id = tr.hotel_id and t.service_partner_id = tr.taxi_company_id
    and t.commercial_agreement = 'partner_commission' and t.active
  where tr.id = p_transfer_id;
$$;

revoke all on function compute_transfer_commission(uuid) from public, anon, authenticated;
grant execute on function compute_transfer_commission(uuid) to service_role;
