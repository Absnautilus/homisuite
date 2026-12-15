-- Follow-up to 20261214203500 (multiple active taxi companies per hotel):
-- a route can now carry its own default company, so routine traffic on a
-- route the hotel always sends to the same company doesn't need a manual
-- pick on every single request. accept_transfer_request below auto-stamps
-- taxi_company_id from the request's route when one is set (and still
-- active for this hotel); a route with no default, or a request with no
-- route_id at all (a guest's free-text pickup point), falls through to the
-- existing unassigned state -- staff picks one manually from TransfersTab,
-- exactly as 20261214203500 already built.
begin;

alter table transfer_routes
  add column default_taxi_company_id uuid references service_partners(id) on delete set null;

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

  -- Only honor the route's default if that company is still an active
  -- relationship for this hotel -- a route can outlive the commercial
  -- agreement its default once pointed at (the hotel dropped that company
  -- from Impostazioni without remembering to also clear every route that
  -- defaulted to it), and silently assigning a dropped company would be
  -- worse than leaving the transfer unassigned for staff to pick one.
  if v_request.route_id is not null then
    select tr.default_taxi_company_id into v_taxi_company_id
    from transfer_routes tr
    where tr.id = v_request.route_id
      and tr.default_taxi_company_id is not null
      and exists (
        select 1 from service_partner_terms spt
        where spt.service_partner_id = tr.default_taxi_company_id
          and spt.hotel_id = v_request.hotel_id
          and spt.active
      );
  end if;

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

commit;
