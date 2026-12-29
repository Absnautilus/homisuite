-- hotels_partner_read only let a partner read a hotel's name once an
-- actual catalog item referenced them (restaurants.partner_id or
-- transfers.taxi_company_id) -- found live while verifying the new
-- directory/requests/terms-negotiation feature: a partner with an
-- *accepted* service_partner_hotel_requests row, or an existing
-- service_partner_terms row, for a hotel with no catalog item yet (the
-- normal state right after acceptance for restaurant/experience_operator,
-- see respond_to_partner_hotel_request's own comment) saw the hotel's
-- name as "—" everywhere apps/partner shows it (HotelConnections.tsx,
-- Hub.tsx's own catalog-rate display). Widening the same policy to cover
-- those two relationships too -- a partner with a real, acknowledged
-- connection to a hotel can see its name, whether or not a catalog item
-- exists yet.
drop policy hotels_partner_read on hotels;

create policy hotels_partner_read on hotels
  for select to authenticated
  using (
    (exists (
      select 1 from restaurants r
      where r.hotel_id = hotels.id and r.partner_id is not null and is_active_partner_user(r.partner_id)
    ))
    or (exists (
      select 1 from experiences e
      where e.hotel_id = hotels.id and e.partner_id is not null and is_active_partner_user(e.partner_id)
    ))
    or (exists (
      select 1 from transfers t
      where t.hotel_id = hotels.id and t.taxi_company_id is not null and is_active_partner_user(t.taxi_company_id)
    ))
    or (exists (
      select 1 from service_partner_terms spt
      where spt.hotel_id = hotels.id and is_active_partner_user(spt.service_partner_id)
    ))
    or (exists (
      select 1 from service_partner_hotel_requests req
      where req.hotel_id = hotels.id and req.status = 'accepted' and is_active_partner_user(req.service_partner_id)
    ))
  );
