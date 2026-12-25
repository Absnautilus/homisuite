-- Transfer's own prestay tracking is NOT get_transfer_tracking
-- (transfers_driver_trip_tracking): that RPC reads from `transfers`, the
-- operational job created only once a taxi company accepts a request
-- (transfers.request_id -> transfer_requests.id) -- a request a guest has
-- just submitted pre-arrival has no such row yet, and may never get one
-- if it's rejected. This RPC reads from transfer_requests instead (the
-- same table create_transfer_request writes to, and the same table the
-- "Aggiungi richiesta" staff flow writes to), left-joined to transfers so
-- the tracking page picks up the richer operational status/driver info
-- once (if) the request is accepted and promoted.
begin;

create function get_transfer_request_tracking(p_request_id uuid) returns table(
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
  driver_vehicle_info text
)
language sql stable security definer set search_path = public as $$
  select
    coalesce(t.status, tr.status), tr.guest_first_name, tr.guest_last_name, tr.pax,
    tr.transfer_date, tr.transfer_time, tr.direction, tr.route_from, tr.route_to, h.name,
    d.name, d.phone, d.vehicle_info
  from transfer_requests tr
  join hotels h on h.id = tr.hotel_id
  left join transfers t on t.request_id = tr.id
  left join transfer_drivers d on d.id = t.driver_id
  where tr.id = p_request_id;
$$;

revoke all on function get_transfer_request_tracking(uuid) from public;
grant execute on function get_transfer_request_tracking(uuid) to anon, authenticated;

commit;
