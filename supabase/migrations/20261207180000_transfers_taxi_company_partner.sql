-- Fase 5 (Homisuite Roadmap), step 2 -- Transfer taxi-company side, reusing
-- Partner Hub (service_partners/service_partner_users/apps/partner, see
-- 20261121100000_service_partners.sql's own header, which already
-- anticipated this).
--
-- Along the way this fixes a real pre-existing gap found while building
-- this: service_partners_manage, service_partner_users_manage and the two
-- credential-issuing Edge Functions were all hardcoded to dining.manage
-- only, even though service_partners has been cross-module infrastructure
-- since Fase 3 (experience_operator already in active use). Widened here
-- to also accept experiences.manage/transfers.manage -- no narrower than
-- before, strictly additive.
begin;

alter table service_partners drop constraint service_partners_kind_check;
alter table service_partners add constraint service_partners_kind_check
  check (kind in ('restaurant', 'experience_operator', 'taxi_company', 'spa', 'other'));

drop policy service_partners_manage on service_partners;
create policy service_partners_manage on service_partners for all to authenticated
  using (
    has_permission_anywhere('dining.manage')
    or has_permission_anywhere('experiences.manage')
    or has_permission_anywhere('transfers.manage')
  )
  with check (
    has_permission_anywhere('dining.manage')
    or has_permission_anywhere('experiences.manage')
    or has_permission_anywhere('transfers.manage')
  );

drop policy service_partner_users_manage on service_partner_users;
create policy service_partner_users_manage on service_partner_users for all to authenticated
  using (
    has_permission_anywhere('dining.manage')
    or has_permission_anywhere('experiences.manage')
    or has_permission_anywhere('transfers.manage')
  )
  with check (
    has_permission_anywhere('dining.manage')
    or has_permission_anywhere('experiences.manage')
    or has_permission_anywhere('transfers.manage')
  );

-- ---------------------------------------------------------------------------
-- Which taxi company sees/responds to a hotel's transfers. FromTo's own
-- design (prisma/schema.prisma: Hotel.primaryTaxiCompanyId) picks one
-- default per hotel rather than a per-transfer choice -- there is no admin
-- UI yet to pick one per-transfer anyway (that's step 4), so this is the
-- only assignment mechanism for now. accept_transfer_request (below)
-- copies it onto the new transfers row at creation time.
-- ---------------------------------------------------------------------------
alter table hotels add column primary_taxi_company_id uuid references service_partners(id) on delete set null;

-- hotels has no authenticated write policy at all (every existing policy
-- is select-only) -- this is the one narrow write a transfers.manage staff
-- member needs, resolved the same way partner_update_capacity resolves
-- "which partner": checked explicitly in the function body, not left to a
-- blanket RLS grant that would also expose every other hotels column.
create function set_primary_taxi_company(p_hotel_id uuid, p_taxi_company_id uuid default null) returns hotels
language plpgsql security definer set search_path = public as $$
declare
  v_hotel hotels%rowtype;
begin
  if not has_permission(legacy_hotel_property_id(p_hotel_id), 'transfers.manage') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_taxi_company_id is not null and not exists (
    select 1 from service_partners where id = p_taxi_company_id and kind = 'taxi_company'
  ) then
    raise exception 'taxi_company_not_found' using errcode = '22023';
  end if;

  update hotels set primary_taxi_company_id = p_taxi_company_id
  where id = p_hotel_id
  returning * into v_hotel;

  if v_hotel.id is null then
    raise exception 'hotel_not_found' using errcode = '22023';
  end if;

  return v_hotel;
end;
$$;

revoke all on function set_primary_taxi_company(uuid, uuid) from public;
grant execute on function set_primary_taxi_company(uuid, uuid) to authenticated;

-- accept_transfer_request: now stamps taxi_company_id from the hotel's
-- primary_taxi_company_id at creation time. Everything else unchanged
-- from the step 1 version.
create or replace function accept_transfer_request(p_request_id uuid) returns transfers
language plpgsql security definer set search_path = public as $$
declare
  v_request transfer_requests%rowtype;
  v_taxi_company_id uuid;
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

  select primary_taxi_company_id into v_taxi_company_id from hotels where id = v_request.hotel_id;

  insert into transfers (
    hotel_id, request_id, taxi_company_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale, created_by
  ) values (
    v_request.hotel_id, v_request.id, v_taxi_company_id, v_request.guest_first_name, v_request.guest_last_name,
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

-- ---------------------------------------------------------------------------
-- Partner-side read + respond, mirroring Dining's
-- partner_respond_to_reservation/restaurant_reservation_requests_partner_read
-- (20261128185304, 20261121110000). No capacity check: unlike a
-- restaurant's seats, a transfer has no shared seat-pool concept -- vehicle/
-- driver availability is step 3's "driver assignment", not something to
-- invent here.
-- ---------------------------------------------------------------------------
alter table transfers add column taxi_response_note text;

create policy transfers_partner_read on transfers for select to authenticated
  using (taxi_company_id is not null and is_active_partner_user(taxi_company_id));

-- hotels_partner_read (20261121110000) only reaches hotels via a dining
-- restaurant's partner_id -- recreated here to also reach them via a
-- transfer's taxi_company_id, so a taxi-company partner can show the
-- hotel name next to each transfer the same way a restaurant partner
-- already does.
drop policy hotels_partner_read on hotels;
create policy hotels_partner_read on hotels for select to authenticated
  using (
    exists (
      select 1 from restaurants r
      where r.hotel_id = hotels.id
        and r.partner_id is not null
        and is_active_partner_user(r.partner_id)
    )
    or exists (
      select 1 from transfers t
      where t.hotel_id = hotels.id
        and t.taxi_company_id is not null
        and is_active_partner_user(t.taxi_company_id)
    )
  );

create function partner_respond_to_transfer(p_transfer_id uuid, p_status text, p_note text default null) returns transfers
language plpgsql security definer set search_path = public as $$
declare
  v_taxi_company_id uuid;
  v_transfer transfers%rowtype;
begin
  if p_status not in ('confirmed', 'rejected_by_taxi') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  select taxi_company_id into v_taxi_company_id from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_taxi_company_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update transfers set
    status = p_status,
    taxi_response_note = p_note
  where id = p_transfer_id and status = 'awaiting_taxi'
  returning * into v_transfer;

  if v_transfer.id is null then
    raise exception 'already_decided' using errcode = '22023';
  end if;

  return v_transfer;
end;
$$;

revoke all on function partner_respond_to_transfer(uuid, text, text) from public;
grant execute on function partner_respond_to_transfer(uuid, text, text) to authenticated;

commit;
