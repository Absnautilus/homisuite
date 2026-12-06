-- Fase 4 (Homisuite Roadmap, "Fase 4 -- Experiences & Specials"): the
-- Specials half. Greenfield, same as Experiences. User's own description:
-- "Sono cose che si possono ordinare per la stanza, esempio torta,
-- pasticcini, petali di rosa, fiori..." -- a small catalog of items a guest
-- orders for their room. Explicitly NOT a capacity/concurrency model
-- (unlike Experiences): there is no shared slot to pool against, so no
-- confirm_*_reservation-style RPC or advisory lock is needed here --
-- claim/complete is a plain RLS-backed UPDATE, guarded client-side with the
-- same optimistic WHERE-clause pattern Dining's updateReservation already
-- uses (mutateOneOrThrow).
--
-- "guest_requests-style claim/fulfill workflow" per the user's own framing:
-- mirrors guest_requests' status vocabulary and accepted_by/accepted_at/
-- completed_at claim shape exactly, but NOT its legacy staff_profiles/
-- current_staff_*() RLS machinery (guard_housekeeping_queue_control,
-- current_staff_hotel(), etc.) -- those predate Core and have no
-- Core-native fallback, the same gap already avoided for Experiences.
-- Specials uses pure has_permission() RLS throughout, and accepted_by/
-- created_by reference profiles(id), not staff_profiles(id).
--
-- Fulfillment, per the user's own explicit choice: "potenzialmente
-- entrambi, piu facile il primo. procederei con la prima opzione senza
-- escludere di poter in futuro aggiungere la seconda" -- staff-only
-- fulfillment now (specials.view gates the order queue, no partner read/
-- write policy exists yet), while `specials.partner_id` is already a
-- plain nullable column pointing at service_partners so a future partner
-- flow (mirroring Experiences' partner_id) can be added without a schema
-- change -- but no partner-side RLS, RPC, or UI is built here.
--
-- No reservation_date/reservation_time: unlike Dining/Experiences, a
-- special order has no future-dated scheduling concept -- it's an
-- immediate room-service-style request, so the catalog has no
-- duration_minutes/max_participants either.
begin;

-- in_development: backend only, no admin or ordering UI exists yet (same
-- reasoning as Experiences' own first-step status). guest_facing = true:
-- the whole point is the guest orders it themselves from the app.
insert into modules (slug, display_name, status, guest_facing) values ('specials', 'Specials', 'in_development', true)
on conflict (slug) do nothing;

insert into permissions (slug, module_id)
select p.slug, module.id
from (values ('specials.view'), ('specials.manage')) as p(slug)
cross join modules module
where module.slug = 'specials'
on conflict (slug) do update set module_id = excluded.module_id;

insert into role_permissions (role_id, permission_id)
select role.id, permission.id
from roles role
join permissions permission on true
where (role.slug, permission.slug) in (
  ('receptionist', 'specials.view'),
  ('manager', 'specials.view'),
  ('manager', 'specials.manage'),
  ('property_admin', 'specials.view'),
  ('property_admin', 'specials.manage'),
  ('organization_admin', 'specials.view'),
  ('organization_admin', 'specials.manage')
)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------
create table special_categories (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  name text not null,
  icon text,
  active boolean not null default true,
  sort_order int not null default 0
);

create index special_categories_hotel_idx on special_categories(hotel_id);

create table specials (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  category_id uuid not null references special_categories(id),
  -- Left for a future partner-fulfilled item (a florist, a bakery) --
  -- see this migration's own header. Unreferenced by any policy or RPC
  -- today; set_null on delete matches experiences.partner_id's own choice.
  partner_id uuid references service_partners(id) on delete set null,
  name text not null,
  description text,
  -- Mirrors request_types.allows_quantity: most items ("petali di rosa")
  -- are a single unit per order; some ("pasticcini") aren't.
  allows_quantity boolean not null default false,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index specials_hotel_idx on specials(hotel_id);
create index specials_partner_id_idx on specials(partner_id);

create trigger specials_set_updated_at
  before update on specials
  for each row execute function set_updated_at();

alter table special_categories enable row level security;
alter table specials enable row level security;

create policy special_categories_public_read on special_categories for select to anon, authenticated
  using (active and hotel_has_module(hotel_id, 'specials'));
create policy special_categories_admin_write on special_categories for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'specials.manage'))
  with check (has_permission(legacy_hotel_property_id(hotel_id), 'specials.manage'));

create policy specials_public_read on specials for select to anon, authenticated
  using (
    active
    and hotel_has_module(hotel_id, 'specials')
    and exists (select 1 from special_categories sc where sc.id = category_id and sc.active)
  );
create policy specials_admin_write on specials for all to authenticated
  using (
    has_permission(legacy_hotel_property_id(hotel_id), 'specials.manage')
    and exists (select 1 from special_categories sc where sc.id = category_id and sc.hotel_id = hotel_id)
  )
  with check (
    has_permission(legacy_hotel_property_id(hotel_id), 'specials.manage')
    and exists (select 1 from special_categories sc where sc.id = category_id and sc.hotel_id = hotel_id)
  );

grant select on special_categories, specials to anon;
grant select, insert, update, delete on special_categories, specials to authenticated;

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
create table special_orders (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  special_id uuid not null references specials(id),
  stay_id uuid references stays(id),
  room_number text,
  guest_name text not null,
  quantity int check (quantity is null or quantity > 0),
  note text,
  status text not null default 'requested'
    check (status in ('requested', 'in_progress', 'completed', 'cancelled')),
  staff_notes text,
  -- Core-native identity throughout (profiles, not staff_profiles) --
  -- see this migration's own header on why guest_requests' legacy claim
  -- machinery isn't reused.
  accepted_by uuid references profiles(id),
  accepted_at timestamptz,
  completed_at timestamptz,
  source text not null default 'staff' check (source in ('staff', 'guest')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index special_orders_hotel_idx on special_orders(hotel_id, status, created_at);
create index special_orders_special_idx on special_orders(special_id);

create trigger special_orders_set_updated_at
  before update on special_orders
  for each row execute function set_updated_at();

alter table special_orders enable row level security;

-- Single operational permission (specials.view) covers claim/complete/
-- cancel/edit: unlike guest_requests' Reception-vs-operational-staff
-- split (guard_housekeeping_queue_control), Specials has no such two-tier
-- staff model to preserve. The claim-race itself is guarded client-side
-- (an UPDATE ... WHERE status = 'requested' ... guard, same shape as
-- Dining's own updateReservation/mutateOneOrThrow) rather than by a
-- dedicated RPC, since there's no capacity invariant to protect server-side.
create policy special_orders_staff on special_orders for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'specials.view'))
  with check (
    has_permission(legacy_hotel_property_id(hotel_id), 'specials.view')
    and exists (select 1 from specials s where s.id = special_id and s.hotel_id = hotel_id)
  );

grant select, insert, update, delete on special_orders to authenticated;

commit;
