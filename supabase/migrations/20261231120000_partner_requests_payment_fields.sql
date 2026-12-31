-- partner_requests() predates the Experiences/Specials payment columns
-- (20261231110000_experiences_specials_online_payments.sql): extend its
-- return shape so ServicesPanel.tsx can show payment status and an
-- "Incassato" action, the same way TransfersTab.tsx already shows
-- payment_status for Transfer. Also surfaces the partner's own
-- payment_mode so the UI can hint "Atteso via Stripe" the way the Transfer
-- table does for taxi companies -- now meaningful for any partner kind,
-- since create-stripe-connect-onboarding-link no longer restricts to
-- taxi_company either.
begin;

drop function if exists partner_requests();

create function partner_requests() returns table(
  module text, item uuid, id uuid, guest text, amount int, day date, at_time time, status text,
  quote jsonb, total numeric, note text,
  payment_status text, payment_method text, payment_link_url text, partner_payment_mode text
) language sql stable security definer set search_path=public,pg_temp as $$
  select 'experiences',e.id,r.id,r.guest_name,r.party_size,r.reservation_date,r.reservation_time,
    r.confirmation_status,r.accepted_quote,
    r.unit_price * case when r.accepted_quote#>>'{tier,mode}'='group' then 1 else r.party_size end
      - r.discount_amount + r.surcharge_amount,r.special_requests,
    r.payment_status,r.payment_method,r.payment_link_url,sp.payment_mode
  from experience_reservation_requests r join experiences e on (e.hotel_id,e.id)=(r.hotel_id,r.experience_id)
    join service_partners sp on sp.id=e.partner_id
  where is_active_partner_user(e.partner_id) and hotel_has_module(e.hotel_id,'experiences')
  union all
  select 'specials',s.id,o.id,o.guest_name,coalesce(o.quantity,1),o.requested_date,o.requested_time,
    o.status,null,o.unit_price*coalesce(o.quantity,1)-o.discount_amount+o.surcharge_amount,o.note,
    o.payment_status,o.payment_method,o.payment_link_url,sp.payment_mode
  from special_orders o join specials s on (s.hotel_id,s.id)=(o.hotel_id,o.special_id)
    join service_partners sp on sp.id=s.partner_id
  where is_active_partner_user(s.partner_id) and hotel_has_module(s.hotel_id,'specials')
$$;

revoke all on function partner_requests() from public, anon;
grant execute on function partner_requests() to authenticated;

commit;
