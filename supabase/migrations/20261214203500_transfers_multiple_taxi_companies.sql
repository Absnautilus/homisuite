-- Fase 5 follow-up -- a hotel can now have several taxi companies active at
-- once instead of exactly one. hotels.primary_taxi_company_id (20261207180000)
-- was a deliberate stopgap -- that migration's own comment already flagged
-- "there is no admin UI yet to pick one per-transfer anyway (that's step 4)".
-- This is step 4. primary_taxi_company_id/set_primary_taxi_company/
-- get_primary_taxi_company are left in place, unused by the app from here
-- on: dropping them would also mean rewriting the two pgTAP suites that
-- cover them (105_transfers_taxi_company_partner, 108_get_primary_taxi_company),
-- which is a bigger, separate piece of work than this change calls for.
--
-- service_partner_terms (20261206120000) already keys on
-- (service_partner_id, hotel_id) -- it was built as cross-module shared
-- infrastructure, not single-company-shaped -- so "which companies serve
-- this hotel right now" is just "its active=true terms rows", no new
-- junction table needed. Along the way this also fixes a real pre-existing
-- gap found while building this: service_partner_terms_admin_write and
-- service_partner_terms_platform_admin_read were hardcoded to dining.manage
-- only (copy-pasted from before service_partner_terms generalized beyond
-- Dining), even though service_partners/service_partner_users' own RLS
-- already accepts dining.manage/experiences.manage/transfers.manage
-- (20261207180000) -- so a transfers-only staff member could not actually
-- save a taxi company's commercial terms at all until now.
begin;

drop policy service_partner_terms_admin_write on service_partner_terms;
create policy service_partner_terms_admin_write on service_partner_terms for all to authenticated
  using (
    has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage')
  )
  with check (
    has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage')
  );

-- Not actually a platform-admin-specific gap (that policy is select-only,
-- additive to the one above), but kept consistent with it for the same
-- reason -- a platform admin reviewing a property should see every
-- service_partner_terms row the property's own staff can, regardless of
-- which module linked it.
drop policy service_partner_terms_platform_admin_read on service_partner_terms;
create policy service_partner_terms_platform_admin_read on service_partner_terms for select to authenticated
  using (platform_operational_read_allowed(legacy_hotel_property_id(hotel_id)));

-- Toggle instead of delete: a hotel that stops using a company keeps its
-- commission history/contact info instead of losing it, and can reactivate
-- the same relationship later without retyping it.
alter table service_partner_terms add column active boolean not null default true;

-- accept_transfer_request: no longer auto-stamps taxi_company_id from a
-- single hotel-wide default. A newly accepted transfer starts unassigned
-- (taxi_company_id null, status stays 'awaiting_taxi' -- now meaning
-- "awaiting a company to be picked" as well as "awaiting that company's
-- confirmation" once one is); assign_transfer_taxi_company (below) is the
-- only way it gets one from here on. Everything else unchanged from the
-- 20261207180000 version.
create or replace function accept_transfer_request(p_request_id uuid) returns transfers
language plpgsql security definer set search_path = public as $$
declare
  v_request transfer_requests%rowtype;
  v_transfer transfers%rowtype;
begin
  select * into v_request from transfer_requests where id = p_request_id;
  if v_request.id is null then
    raise exception 'request_not_found' using errcode = '22023';
  end if;

  if not has_permission(legacy_hotel_property_id(v_request.hotel_id), 'transfers.view') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update transfer_requests set
    status = 'accepted',
    reviewed_at = now(),
    reviewed_by = auth.uid()
  where id = p_request_id and status = 'pending';

  if not found then
    raise exception 'already_decided' using errcode = '22023';
  end if;

  insert into transfers (
    hotel_id, request_id, taxi_company_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale, created_by
  ) values (
    v_request.hotel_id, v_request.id, null, v_request.guest_first_name, v_request.guest_last_name,
    v_request.guest_email, v_request.guest_phone, v_request.room_number, v_request.booking_number,
    v_request.pax, v_request.bags_personal, v_request.bags_cabin, v_request.bags_standard, v_request.bags_large,
    v_request.transfer_date, v_request.transfer_time, v_request.direction, v_request.route_id,
    v_request.route_from, v_request.route_to, v_request.quoted_price,
    v_request.arrival_mode, v_request.estimated_arrival_time, v_request.flight_or_train_number,
    v_request.flight_or_train_origin, v_request.notes, v_request.locale, auth.uid()
  )
  returning * into v_transfer;

  return v_transfer;
end;
$$;

-- Assigns (or reassigns, or -- with a null company -- unassigns) which
-- taxi company handles a transfer. Only a company this hotel currently has
-- active (service_partner_terms.active) can be picked, so staff can't
-- route a transfer to a company the hotel has since dropped. Resets status
-- to 'awaiting_taxi' on every (re)assignment -- a newly picked company
-- hasn't had a chance to respond yet, same as a brand-new unassigned
-- transfer -- except from a terminal state (completed/cancelled), which
-- this rejects outright: a finished or cancelled transfer isn't up for
-- reassignment.
create function assign_transfer_taxi_company(p_transfer_id uuid, p_taxi_company_id uuid default null) returns transfers
language plpgsql security definer set search_path = public as $$
declare
  v_hotel_id uuid;
  v_status text;
  v_transfer transfers%rowtype;
begin
  select hotel_id, status into v_hotel_id, v_status from transfers where id = p_transfer_id;
  if v_hotel_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if not has_permission(legacy_hotel_property_id(v_hotel_id), 'transfers.manage') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if v_status in ('completed', 'cancelled') then
    raise exception 'transfer_already_finished' using errcode = '22023';
  end if;

  if p_taxi_company_id is not null and not exists (
    select 1 from service_partners sp
    join service_partner_terms spt on spt.service_partner_id = sp.id
    where sp.id = p_taxi_company_id and sp.kind = 'taxi_company'
      and spt.hotel_id = v_hotel_id and spt.active
  ) then
    raise exception 'taxi_company_not_active_for_hotel' using errcode = '22023';
  end if;

  update transfers set
    taxi_company_id = p_taxi_company_id,
    status = 'awaiting_taxi',
    taxi_response_note = null
  where id = p_transfer_id
  returning * into v_transfer;

  return v_transfer;
end;
$$;

revoke all on function assign_transfer_taxi_company(uuid, uuid) from public;
grant execute on function assign_transfer_taxi_company(uuid, uuid) to authenticated;

commit;
