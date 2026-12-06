-- Fase 5 (Homisuite Roadmap), step 1 -- Transfer, hotel-facing half only.
-- User's explicit choice after reviewing the FromTo repo audit (Next.js/
-- Prisma/NextAuth prototype, zero overlap with Homisuite's Supabase/RLS
-- stack beyond raw TS/React/Postgres, zero tests/CI, demo data only):
-- NATIVE build, not a port. FromTo's Prisma schema (prisma/schema.prisma)
-- is used here only as a functional reference for the domain -- no Prisma/
-- NextAuth code is reused.
--
-- The `transfers` module itself already exists (slug registered, status
-- in_development, nav/entitlement wired to a PlaceholderPage) -- this adds
-- permissions and the actual schema/business logic, not the module row.
--
-- Scope: hotel staff catalog (routes + day/night pax-tier pricing) and
-- guest request intake + hotel review (accept/reject). The taxi-company
-- confirmation, driver assignment, live trip tracking and accounting
-- layers FromTo also has are deliberately deferred to later steps (see
-- this phase's own task breakdown) -- `transfers.taxi_company_id` is a
-- plain nullable placeholder pointing at the already-generalized
-- service_partners (mirroring experiences.partner_id/specials.partner_id),
-- unused by any policy or RPC yet.
--
-- Pure Core-permission RLS throughout (has_permission(), profiles not
-- staff_profiles) -- same reasoning as Experiences/Specials: a brand-new
-- module has no legacy staff session to bridge.
--
-- Guest request intake is deliberately NOT gated by guest_stay_from_token
-- (unlike Dining/Experiences/Specials): a transfer is routinely requested
-- before a stay's own check-in exists at all (the guest isn't at the hotel
-- yet), which is exactly why FromTo's own design uses a public per-hotel
-- link (hotels.slug there, hotels.guest_slug here -- already resolved
-- publicly by resolve_hotel_guest_slug) with no login step, rather than a
-- stay-bound session. Mirroring Dining's own token-gated pattern here
-- would be reproducing a worse fit for this domain, not consistency for
-- its own sake. FromTo also never gives a guest a self-service "my
-- requests" list/cancel for the pending-request stage (only a hotel-side
-- accept/reject) -- native build replicates that real behavior rather
-- than inventing a self-service surface the reference product never had.
begin;

update modules set guest_facing = true where slug = 'transfers';

insert into permissions (slug, module_id)
select p.slug, m.id
from (values ('transfers.view'), ('transfers.manage')) as p(slug)
cross join modules m
where m.slug = 'transfers'
on conflict (slug) do update set module_id = excluded.module_id;

insert into role_permissions (role_id, permission_id)
select role.id, permission.id
from roles role
join permissions permission on true
where (role.slug, permission.slug) in (
  ('receptionist', 'transfers.view'),
  ('manager', 'transfers.view'),
  ('manager', 'transfers.manage'),
  ('property_admin', 'transfers.view'),
  ('property_admin', 'transfers.manage'),
  ('organization_admin', 'transfers.view'),
  ('organization_admin', 'transfers.manage')
)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Catalog: points (airport/station/port/other) + day/night, per-pax-band
-- pricing. One row per point+mode (e.g. "Aeroporto Marco Polo" by private
-- car vs. car+water-taxi), same modeling choice as FromTo's HotelRoute.
-- ---------------------------------------------------------------------------
create table transfer_routes (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  point_label text not null,
  point_category text not null default 'other'
    check (point_category in ('airport', 'station', 'port', 'other')),
  transfer_mode text,
  -- Per-locale text, {"it": "...", "en": "...", ...} -- "it" is the only
  -- required key, same fallback rule as FromTo's own descriptionArrival/
  -- descriptionDeparture. Split by direction: meeting instructions differ
  -- ("attendiamo in arrivi" vs. "ritiro in hall").
  description_arrival jsonb,
  description_departure jsonb,
  duration_minutes int check (duration_minutes is null or duration_minutes > 0),
  -- {"day": {"1-4": 95, "5": 105, ...}, "night": {"1-4": 105, ...}} -- pax
  -- bands "1-4","5","6","7","8"; a pax count above the highest band uses
  -- that band's price (computed in compute_transfer_price below).
  price_tiers jsonb not null default '{"day": {}, "night": {}}'::jsonb,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index transfer_routes_hotel_idx on transfer_routes(hotel_id);

create trigger transfer_routes_set_updated_at
  before update on transfer_routes
  for each row execute function set_updated_at();

alter table transfer_routes enable row level security;

create policy transfer_routes_public_read on transfer_routes for select to anon, authenticated
  using (active and hotel_has_module(hotel_id, 'transfers'));
create policy transfer_routes_admin_write on transfer_routes for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage'))
  with check (has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage'));

grant select on transfer_routes to anon;
grant select, insert, update, delete on transfer_routes to authenticated;

-- Mirrors FromTo's pricing.ts exactly (pax-band lookup, 1-4 flat then one
-- price per extra passenger up to 8, day/night split) and night.ts's own
-- window (22:00 inclusive to 07:00 exclusive).
create function is_transfer_night_time(p_time time) returns boolean
language sql immutable as $$
  select p_time >= '22:00' or p_time < '07:00'
$$;

create function compute_transfer_price(p_tiers jsonb, p_pax int, p_is_night boolean) returns numeric
language sql immutable as $$
  select (p_tiers -> (case when p_is_night then 'night' else 'day' end) ->>
    (case when p_pax <= 4 then '1-4' when p_pax >= 8 then '8' else p_pax::text end))::numeric
$$;

-- ---------------------------------------------------------------------------
-- Guest-submitted requests, pending hotel review.
-- ---------------------------------------------------------------------------
create table transfer_requests (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),

  guest_first_name text not null,
  guest_last_name text not null,
  guest_email text not null,
  guest_phone text not null,
  room_number text,
  booking_number text,
  pax int not null check (pax > 0),
  bags_personal int not null default 0 check (bags_personal >= 0),
  bags_cabin int not null default 0 check (bags_cabin >= 0),
  bags_standard int not null default 0 check (bags_standard >= 0),
  bags_large int not null default 0 check (bags_large >= 0),

  transfer_date date not null,
  transfer_time time not null,
  -- Generated, not client-trusted: the night-rate band depends on the
  -- actual chosen time, same reasoning as every other derived/normalized
  -- column in this schema (e.g. stays.guest_last_name_normalized).
  is_night_service boolean generated always as (is_transfer_night_time(transfer_time)) stored,

  direction text not null check (direction in ('arrival', 'departure')),
  route_id uuid references transfer_routes(id),
  route_from text not null,
  route_to text not null,
  quoted_price numeric,

  -- Only meaningful when direction = 'arrival' (how the guest reaches the
  -- meeting point); not DB-enforced against direction, same soft-rule
  -- posture as e.g. specials.allows_quantity vs. special_orders.quantity.
  arrival_mode text check (arrival_mode is null or arrival_mode in ('car', 'bus', 'train', 'plane', 'ship')),
  estimated_arrival_time time,
  flight_or_train_number text,
  flight_or_train_origin text,
  notes text,
  locale text not null default 'it',

  reviewed_at timestamptz,
  reviewed_by uuid references profiles(id),
  rejection_reason text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index transfer_requests_hotel_idx on transfer_requests(hotel_id, status, transfer_date);

create trigger transfer_requests_set_updated_at
  before update on transfer_requests
  for each row execute function set_updated_at();

alter table transfer_requests enable row level security;

-- No anon/guest SELECT or UPDATE policy at all: a submitted request is
-- write-only for its guest (through the RPC below) and staff-visible only
-- -- mirrors FromTo's own behavior (no guest-facing "my requests" list for
-- the pending stage).
create policy transfer_requests_staff on transfer_requests for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'transfers.view'))
  with check (has_permission(legacy_hotel_property_id(hotel_id), 'transfers.view'));

grant select, insert, update, delete on transfer_requests to authenticated;

-- ---------------------------------------------------------------------------
-- Confirmed transfers. Full future shape carried now (taxi_company_id)
-- the same way experiences.partner_id/specials.partner_id were: a plain
-- nullable placeholder, unreferenced by any policy or RPC until the
-- taxi-company step actually builds on it. Driver assignment/trip-status/
-- commission columns are NOT added here -- there is no drivers concept
-- yet to point at, unlike service_partners which already existed.
-- ---------------------------------------------------------------------------
create table transfers (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  request_id uuid references transfer_requests(id),
  taxi_company_id uuid references service_partners(id) on delete set null,

  status text not null default 'awaiting_taxi' check (status in (
    'awaiting_taxi', 'confirmed', 'rejected_by_taxi', 'assigned',
    'in_progress', 'completed', 'cancelled'
  )),

  guest_first_name text not null,
  guest_last_name text not null,
  guest_email text,
  guest_phone text,
  room_number text,
  booking_number text,
  pax int not null check (pax > 0),
  bags_personal int not null default 0 check (bags_personal >= 0),
  bags_cabin int not null default 0 check (bags_cabin >= 0),
  bags_standard int not null default 0 check (bags_standard >= 0),
  bags_large int not null default 0 check (bags_large >= 0),

  transfer_date date not null,
  transfer_time time not null,
  is_night_service boolean generated always as (is_transfer_night_time(transfer_time)) stored,

  direction text not null check (direction in ('arrival', 'departure')),
  route_id uuid references transfer_routes(id),
  route_from text not null,
  route_to text not null,
  arrival_mode text check (arrival_mode is null or arrival_mode in ('car', 'bus', 'train', 'plane', 'ship')),
  estimated_arrival_time time,
  flight_or_train_number text,
  flight_or_train_origin text,
  notes text,
  locale text not null default 'it',

  price numeric,

  cancelled_at timestamptz,
  cancelled_by uuid references profiles(id),
  cancellation_reason text,

  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index transfers_request_id_idx on transfers(request_id) where request_id is not null;
create index transfers_hotel_idx on transfers(hotel_id, transfer_date);
create index transfers_taxi_company_idx on transfers(taxi_company_id);

create trigger transfers_set_updated_at
  before update on transfers
  for each row execute function set_updated_at();

alter table transfers enable row level security;

create policy transfers_staff on transfers for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'transfers.view'))
  with check (
    has_permission(legacy_hotel_property_id(hotel_id), 'transfers.view')
    and (route_id is null or exists (select 1 from transfer_routes r where r.id = route_id and r.hotel_id = hotel_id))
  );

grant select, insert, update, delete on transfers to authenticated;

-- ---------------------------------------------------------------------------
-- Guest intake RPC -- public, no stay/token at all (see migration header).
-- ---------------------------------------------------------------------------
create function create_transfer_request(
  p_hotel_slug text,
  p_guest_first_name text,
  p_guest_last_name text,
  p_guest_email text,
  p_guest_phone text,
  p_pax int,
  p_transfer_date date,
  p_transfer_time time,
  p_direction text,
  p_route_from text,
  p_route_to text,
  p_room_number text default null,
  p_booking_number text default null,
  p_bags_personal int default 0,
  p_bags_cabin int default 0,
  p_bags_standard int default 0,
  p_bags_large int default 0,
  p_route_id uuid default null,
  p_arrival_mode text default null,
  p_estimated_arrival_time time default null,
  p_flight_or_train_number text default null,
  p_flight_or_train_origin text default null,
  p_notes text default null,
  p_locale text default 'it'
) returns transfer_requests
language plpgsql security definer set search_path = public as $$
declare
  v_hotel_id uuid;
  v_route_hotel_id uuid;
  v_route_tiers jsonb;
  v_quoted_price numeric;
  v_request transfer_requests%rowtype;
begin
  select id into v_hotel_id from hotels where guest_slug = p_hotel_slug and active;
  if v_hotel_id is null then
    raise exception 'hotel_not_found' using errcode = '22023';
  end if;

  if not hotel_has_module(v_hotel_id, 'transfers') then
    raise exception 'transfers_not_enabled' using errcode = '42501';
  end if;

  if p_direction not in ('arrival', 'departure') then
    raise exception 'invalid_direction' using errcode = '22023';
  end if;
  if p_pax is null or p_pax < 1 then
    raise exception 'invalid_pax' using errcode = '22023';
  end if;
  if p_transfer_date is null or p_transfer_date < current_date then
    raise exception 'invalid_transfer_date' using errcode = '22023';
  end if;
  if p_transfer_time is null then
    raise exception 'invalid_transfer_time' using errcode = '22023';
  end if;
  if coalesce(trim(p_guest_first_name), '') = '' or coalesce(trim(p_guest_last_name), '') = '' then
    raise exception 'guest_name_required' using errcode = '22023';
  end if;
  if coalesce(trim(p_guest_email), '') = '' or coalesce(trim(p_guest_phone), '') = '' then
    raise exception 'guest_contact_required' using errcode = '22023';
  end if;
  if coalesce(trim(p_route_from), '') = '' or coalesce(trim(p_route_to), '') = '' then
    raise exception 'route_required' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'notes_too_long' using errcode = '22023';
  end if;

  if p_route_id is not null then
    select hotel_id, price_tiers into v_route_hotel_id, v_route_tiers
      from transfer_routes where id = p_route_id and active;
    if v_route_hotel_id is null or v_route_hotel_id <> v_hotel_id then
      raise exception 'route_not_found' using errcode = '22023';
    end if;
    v_quoted_price := compute_transfer_price(v_route_tiers, p_pax, is_transfer_night_time(p_transfer_time));
  end if;

  insert into transfer_requests (
    hotel_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, quoted_price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale
  ) values (
    v_hotel_id, p_guest_first_name, p_guest_last_name, p_guest_email, p_guest_phone,
    p_room_number, p_booking_number, p_pax, p_bags_personal, p_bags_cabin, p_bags_standard, p_bags_large,
    p_transfer_date, p_transfer_time, p_direction, p_route_id, p_route_from, p_route_to, v_quoted_price,
    p_arrival_mode, p_estimated_arrival_time, p_flight_or_train_number, p_flight_or_train_origin,
    p_notes, p_locale
  )
  returning * into v_request;

  return v_request;
end;
$$;

revoke all on function create_transfer_request(
  text, text, text, text, text, int, date, time, text, text, text,
  text, text, int, int, int, int, uuid, text, time, text, text, text, text
) from public;
grant execute on function create_transfer_request(
  text, text, text, text, text, int, date, time, text, text, text,
  text, text, int, int, int, int, uuid, text, time, text, text, text, text
) to anon;

-- ---------------------------------------------------------------------------
-- accept_transfer_request: the one multi-table transition (request ->
-- transfer), so it needs the atomic guard an RPC gives; reject is a
-- single-table status change and stays a plain guarded UPDATE via RLS
-- (same split Specials' own claim/complete-vs-create-RPC decision made).
-- ---------------------------------------------------------------------------
create function accept_transfer_request(p_request_id uuid) returns transfers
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
    hotel_id, request_id, guest_first_name, guest_last_name, guest_email, guest_phone,
    room_number, booking_number, pax, bags_personal, bags_cabin, bags_standard, bags_large,
    transfer_date, transfer_time, direction, route_id, route_from, route_to, price,
    arrival_mode, estimated_arrival_time, flight_or_train_number, flight_or_train_origin,
    notes, locale, created_by
  ) values (
    v_request.hotel_id, v_request.id, v_request.guest_first_name, v_request.guest_last_name,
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

revoke all on function accept_transfer_request(uuid) from public;
grant execute on function accept_transfer_request(uuid) to authenticated;

commit;
