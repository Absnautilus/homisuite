-- Two independent additions to Transfer, requested together:
--
-- 1) vehicle_type: a structured car/boat/car_and_boat field, settable by the
--    hotel per route (transfer_routes) and by the partner per fleet vehicle
--    (partner_vehicles) -- text + check constraint, matching this table's own
--    existing convention (point_category, commission_type) rather than a
--    native Postgres enum, so a future 4th value is a one-line constraint
--    edit, not a type migration.
--
-- 2) A guest-facing "request received" confirmation email, fired via the
--    same pg_net trigger mechanism already used for guest_requests/
--    housekeeping messages (see 20260827121300 and
--    20260827122700_guest_request_webhook_live_endpoint_fix for the
--    precedent this copies: Studio has no Database Webhooks page on this
--    project, so the trigger calls net.http_post itself). Only fires when
--    guest_email is set -- a staff-created request (source='staff') may not
--    have one, and there is nothing useful to email in that case.
begin;

alter table transfer_routes
  add column vehicle_type text check (vehicle_type is null or vehicle_type in ('car', 'boat', 'car_and_boat'));

alter table partner_vehicles
  add column vehicle_type text not null default 'car' check (vehicle_type in ('car', 'boat', 'car_and_boat'));

-- partner_vehicles grants are column-level (see 20261220123000_partner_fleet
-- migration's own grant line) -- the new column needs its own grant or
-- FleetPanel's insert/update would be silently rejected by PostgREST.
grant insert(vehicle_type), update(vehicle_type) on partner_vehicles to authenticated;

create function notify_transfer_request_received() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.guest_email is not null then
    perform net.http_post(
      url := 'https://flyedzqqdrxxtxchoeer.supabase.co/functions/v1/send-transfer-request-email',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZseWVkenFxZHJ4eHR4Y2hvZWVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc4OTUwNTQsImV4cCI6MjEwMzQ3MTA1NH0.c6z6VldYjWf-ITHgAh1bhBHAaoc75uP1jlZo-E0YdTo'
      ),
      body := jsonb_build_object('type', 'INSERT', 'table', 'transfer_requests', 'record', to_jsonb(NEW))
    );
  end if;
  return new;
end;
$$;

create trigger transfer_requests_notify_after_insert
  after insert on transfer_requests
  for each row execute function notify_transfer_request_received();

commit;
