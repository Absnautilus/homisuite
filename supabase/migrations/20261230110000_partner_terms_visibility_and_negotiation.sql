-- service_partner_terms (commission/partnership terms) today: hotel staff
-- can read and write it (service_partner_terms_admin_write), the partner
-- side has no read access to it at all -- a restaurant/experience/taxi
-- company currently cannot see its own agreed commission on this platform,
-- only the hotel can. And only the hotel can ever write it: there is no
-- partner-initiated path to propose or change terms.
--
-- This adds: a partner-side read policy (visibility on both sides, for
-- every kind, not just taxi -- the existing policy was never kind-scoped
-- to begin with, so nothing else changes), and a light negotiation
-- shape -- negotiation_status + proposed_by -- so either side can put
-- forward terms and the other side explicitly accepts them, rather than
-- only the hotel ever being able to set a number unilaterally.
--
-- The existing hotel admin_write policy is untouched: a hotel can still
-- directly set terms exactly as today (dining/experiences Settings,
-- setTaxiCompanyLinkActive's own upsert) -- that path doesn't touch
-- negotiation_status, so a row it touches keeps whatever negotiation
-- state it already had. A hotel editing terms while a partner's proposal
-- is still pending won't auto-clear that pending flag -- a known rough
-- edge, not solved here: the hotel's own direct edit already is the
-- authoritative "no, here are the real terms" answer in practice, and
-- the partner-facing UI re-reads the row live either way.

alter table service_partner_terms
  add column negotiation_status text not null default 'agreed'
    check (negotiation_status in ('proposed', 'agreed')),
  add column proposed_by text check (proposed_by in ('hotel', 'partner'));

create policy service_partner_terms_partner_read on service_partner_terms
  for select to authenticated
  using (is_active_partner_user(service_partner_id));

grant select on service_partner_terms to authenticated;

-- Either side proposes a full set of terms; upserts so the very first
-- proposal (for a pair with no service_partner_terms row yet) and a
-- counter-proposal over an existing one are the same call. Requires some
-- prior relationship to already exist (an accepted connection request, or
-- -- for the ~25 companies that predate the request system -- an existing
-- terms row) so a partner can't invent terms for a hotel it has no
-- relationship with by guessing a hotel_id.
create or replace function propose_partner_terms(
  p_hotel_id uuid,
  p_service_partner_id uuid,
  p_commercial_agreement text,
  p_commission_rate numeric,
  p_commission_type text,
  p_commission_basis text,
  p_booking_notes text default null
)
returns void
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  v_side text;
begin
  if has_permission(legacy_hotel_property_id(p_hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(p_hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(p_hotel_id), 'transfers.manage')
  then
    v_side := 'hotel';
  elsif is_active_partner_user(p_service_partner_id) then
    v_side := 'partner';
  else
    raise exception 'Non hai i permessi per proporre condizioni per questa coppia hotel/partner.';
  end if;

  if not exists (select 1 from service_partner_terms where service_partner_id = p_service_partner_id and hotel_id = p_hotel_id)
    and not exists (
      select 1 from service_partner_hotel_requests
      where service_partner_id = p_service_partner_id and hotel_id = p_hotel_id and status = 'accepted'
    )
  then
    raise exception 'Nessuna collaborazione attiva tra questo hotel e questo partner.';
  end if;

  insert into service_partner_terms (
    service_partner_id, hotel_id, commercial_agreement, commission_rate, commission_type, commission_basis,
    booking_notes, negotiation_status, proposed_by
  )
  values (
    p_service_partner_id, p_hotel_id, p_commercial_agreement, p_commission_rate, p_commission_type, p_commission_basis,
    p_booking_notes, 'proposed', v_side
  )
  on conflict (service_partner_id, hotel_id) do update set
    commercial_agreement = excluded.commercial_agreement,
    commission_rate = excluded.commission_rate,
    commission_type = excluded.commission_type,
    commission_basis = excluded.commission_basis,
    booking_notes = excluded.booking_notes,
    negotiation_status = 'proposed',
    proposed_by = v_side,
    updated_at = now();
end;
$$;

grant execute on function propose_partner_terms(uuid, uuid, text, numeric, text, text, text) to authenticated;

-- The *other* side's acceptance -- whoever didn't make the last proposal.
-- Values are left exactly as proposed; this only flips the status.
create or replace function accept_partner_terms(p_hotel_id uuid, p_service_partner_id uuid)
returns void
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  v_side text;
  v_proposed_by text;
begin
  if has_permission(legacy_hotel_property_id(p_hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(p_hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(p_hotel_id), 'transfers.manage')
  then
    v_side := 'hotel';
  elsif is_active_partner_user(p_service_partner_id) then
    v_side := 'partner';
  else
    raise exception 'Non hai i permessi per accettare condizioni per questa coppia hotel/partner.';
  end if;

  select proposed_by into v_proposed_by
  from service_partner_terms
  where service_partner_id = p_service_partner_id and hotel_id = p_hotel_id and negotiation_status = 'proposed';

  if v_proposed_by is null then
    raise exception 'Nessuna proposta in attesa per questa coppia hotel/partner.';
  end if;
  if v_proposed_by = v_side then
    raise exception 'Non puoi accettare la tua stessa proposta.';
  end if;

  update service_partner_terms
  set negotiation_status = 'agreed', proposed_by = null, updated_at = now()
  where service_partner_id = p_service_partner_id and hotel_id = p_hotel_id;
end;
$$;

grant execute on function accept_partner_terms(uuid, uuid) to authenticated;
