-- Fase 5 (Homisuite Roadmap), step 3 -- driver assignment, trip status, and
-- the public guest tracking page. FromTo's own schema (prisma/schema.prisma:
-- Driver, Transfer.driverId/tripStartedAt/tripCompletedAt/guestTrackingToken,
-- TripStatusEvent) is used here only as a functional reference, same posture
-- as step 1/2 -- native build, not a port.
--
-- Scope decisions:
--  - transfer_drivers is new, scoped-by-service_partner infrastructure,
--    mirroring service_partner_hours/service_partner_blackout_dates exactly
--    (partner-owned, RLS via is_active_partner_user, nothing staff/guest-
--    facing reads it directly).
--  - No separate trip-status-event log table (FromTo's TripStatusEvent):
--    transfers.status itself plus trip_started_at/trip_completed_at is
--    enough to drive both apps/partner's UI and the guest tracking page;
--    a finer-grained timeline can be added later if a real need shows up.
--  - The public tracking link is just /trasferimento/<transfers.id> (apps/
--    guest, see App.tsx) -- transfers.id is already an unguessable
--    gen_random_uuid(), so no separate guestTrackingToken column is needed.
--  - No guest-facing request *submission* form yet (still step 1's own gap,
--    not new scope for this step) -- a transfer reaches a guest's tracking
--    link via a request hotel staff already accepted (accept_transfer_request)
--    and a taxi company already confirmed (partner_respond_to_transfer),
--    same as before this migration.
begin;

-- ---------------------------------------------------------------------------
-- transfer_drivers
-- ---------------------------------------------------------------------------
create table transfer_drivers (
  id uuid primary key default gen_random_uuid(),
  service_partner_id uuid not null references service_partners(id) on delete cascade,
  name text not null,
  phone text not null,
  vehicle_info text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index transfer_drivers_partner_idx on transfer_drivers(service_partner_id);

alter table transfer_drivers enable row level security;

create policy transfer_drivers_manage on transfer_drivers for all to authenticated
  using (is_active_partner_user(service_partner_id))
  with check (is_active_partner_user(service_partner_id));

grant select, insert, update, delete on transfer_drivers to authenticated;

-- ---------------------------------------------------------------------------
-- transfers: driver + trip timestamps
-- ---------------------------------------------------------------------------
alter table transfers add column driver_id uuid references transfer_drivers(id) on delete set null;
alter table transfers add column trip_started_at timestamptz;
alter table transfers add column trip_completed_at timestamptz;

-- ---------------------------------------------------------------------------
-- partner_assign_driver: confirmed -> assigned (first assignment), or
-- assigned -> assigned (swap the driver) -- same atomic-guard shape as
-- partner_respond_to_transfer, just a wider set of "still open" statuses.
-- ---------------------------------------------------------------------------
create function partner_assign_driver(p_transfer_id uuid, p_driver_id uuid) returns transfers
language plpgsql security definer set search_path = public as $$
declare
  v_taxi_company_id uuid;
  v_driver_partner_id uuid;
  v_transfer transfers%rowtype;
begin
  select taxi_company_id into v_taxi_company_id from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_taxi_company_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select service_partner_id into v_driver_partner_id from transfer_drivers where id = p_driver_id and active;
  if v_driver_partner_id is null or v_driver_partner_id <> v_taxi_company_id then
    raise exception 'driver_not_found' using errcode = '22023';
  end if;

  update transfers set
    driver_id = p_driver_id,
    status = 'assigned'
  where id = p_transfer_id and status in ('confirmed', 'assigned')
  returning * into v_transfer;

  if v_transfer.id is null then
    raise exception 'invalid_transfer_status' using errcode = '22023';
  end if;

  return v_transfer;
end;
$$;

revoke all on function partner_assign_driver(uuid, uuid) from public;
grant execute on function partner_assign_driver(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- partner_update_trip_status: assigned -> in_progress -> completed, one
-- step at a time, each stamping its own timestamp. The required-previous-
-- status check is folded into the UPDATE's own WHERE (not a separate SELECT
-- check beforehand) so a concurrent double-call can't both succeed.
-- ---------------------------------------------------------------------------
create function partner_update_trip_status(p_transfer_id uuid, p_status text) returns transfers
language plpgsql security definer set search_path = public as $$
declare
  v_taxi_company_id uuid;
  v_required_status text;
  v_transfer transfers%rowtype;
begin
  if p_status not in ('in_progress', 'completed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  v_required_status := case when p_status = 'in_progress' then 'assigned' else 'in_progress' end;

  select taxi_company_id into v_taxi_company_id from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_taxi_company_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update transfers set
    status = p_status,
    trip_started_at = case when p_status = 'in_progress' then now() else trip_started_at end,
    trip_completed_at = case when p_status = 'completed' then now() else trip_completed_at end
  where id = p_transfer_id and status = v_required_status
  returning * into v_transfer;

  if v_transfer.id is null then
    raise exception 'invalid_transfer_status' using errcode = '22023';
  end if;

  return v_transfer;
end;
$$;

revoke all on function partner_update_trip_status(uuid, text) from public;
grant execute on function partner_update_trip_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- get_transfer_tracking: the public guest tracking page's sole access path
-- -- mirrors resolve_hotel_guest_slug's own shape (security definer, anon-
-- grantable, returns a curated table rather than exposing transfers/hotels/
-- transfer_drivers via RLS). Guest contact fields (email/phone/booking
-- number) are deliberately left out -- a tracking page needs the trip's
-- own status, not to re-display what the guest already knows they typed.
-- ---------------------------------------------------------------------------
create function get_transfer_tracking(p_transfer_id uuid) returns table(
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
  driver_vehicle_info text,
  trip_started_at timestamptz,
  trip_completed_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select
    t.status, t.guest_first_name, t.guest_last_name, t.pax, t.transfer_date, t.transfer_time,
    t.direction, t.route_from, t.route_to, h.name,
    d.name, d.phone, d.vehicle_info,
    t.trip_started_at, t.trip_completed_at
  from transfers t
  join hotels h on h.id = t.hotel_id
  left join transfer_drivers d on d.id = t.driver_id
  where t.id = p_transfer_id;
$$;

revoke all on function get_transfer_tracking(uuid) from public;
grant execute on function get_transfer_tracking(uuid) to anon, authenticated;

commit;
