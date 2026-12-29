-- hotels_partner_read_via_connections (previous migration) only covered an
-- *accepted* service_partner_hotel_requests row -- found live right after
-- fixing search_hotel_directory's own bug: a partner who just invited a
-- hotel themselves (status still 'pending') saw the hotel's name as "—" in
-- "Richieste inviate", even though they're the one who searched for and
-- chose that exact hotel moments earlier. No new information is withheld
-- by showing it -- they already knew the name well enough to search for
-- it -- so widen the request clause to any status for a partner-initiated
-- request, not only 'accepted'. A hotel-initiated request (the partner
-- didn't pick the hotel, the hotel picked them) stays accepted-only: no
-- reason to reveal a hotel's name to someone it hasn't connected with yet
-- just because that hotel tried to invite them.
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
      where req.hotel_id = hotels.id and is_active_partner_user(req.service_partner_id)
        and (req.status = 'accepted' or req.initiated_by = 'partner')
    ))
  );
