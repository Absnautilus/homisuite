-- Fase 4 (Homisuite Roadmap, "Fase 4 -- Experiences & Specials"):
-- Experiences half. Greenfield (no legacy predecessor -- section 1.8 of
-- the roadmap confirms zero tables, zero files existed before this).
-- "Attività prenotabili con slot/capienza" (user's own description): a
-- bookable activity (tour, cooking class, spa treatment...) with a
-- participant cap per date+time, run either in-house or by an external
-- operator -- reuses the Partner Core generalized in Fase 3
-- (service_partners.kind already included 'experience_operator' from day
-- one) rather than inventing a parallel partner concept.
--
-- Deliberately narrower than Dining's current shape, which only grew its
-- richer fields (guest_preference_tags, assigned_to, the 6-state status
-- vocabulary, curated guest-facing copy) over many later iterations in
-- response to real usage -- starting there would be designing for
-- hypotheticals. This mirrors Dining's OWN first version instead.
--
-- Also deliberately Core-permission-only (has_permission(), no
-- current_staff_hotel_for_module()/current_staff_manages_front_desk()):
-- those two are staff_profiles-only with no Core-native fallback (the
-- exact gap found and worked around during Fase 3's own verification --
-- see that commit). A brand-new module has no legacy session to bridge,
-- so there's no reason to inherit that gap.
--
-- No guest-facing self-service booking: Dining itself, despite being far
-- more mature, still has none (restaurant_reservation_requests grants
-- nothing to anon; `source='guest'` only records how a staff-entered
-- booking arrived, e.g. by phone). Experiences mirrors that scope exactly
-- -- guests browse the public catalog, staff (or the linked partner)
-- enters the actual booking.
begin;

-- in_development, not testing/beta: this step is backend only, no admin
-- or booking UI exists yet (same status Transfer's own placeholder
-- module uses for the same reason). guest_facing = true since the
-- catalog is meant to be anon/guest-readable, same as dining.
insert into modules (slug, display_name, status, guest_facing) values ('experiences', 'Experiences', 'in_development', true)
on conflict (slug) do nothing;

insert into permissions (slug, module_id)
select p.slug, module.id
from (values ('experiences.view'), ('experiences.manage')) as p(slug)
cross join modules module
where module.slug = 'experiences'
on conflict (slug) do update set module_id = excluded.module_id;

insert into role_permissions (role_id, permission_id)
select role.id, permission.id
from roles role
join permissions permission on true
where (role.slug, permission.slug) in (
  ('receptionist', 'experiences.view'),
  ('manager', 'experiences.view'),
  ('manager', 'experiences.manage'),
  ('property_admin', 'experiences.view'),
  ('property_admin', 'experiences.manage'),
  ('organization_admin', 'experiences.view'),
  ('organization_admin', 'experiences.manage')
)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------
create table experience_categories (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  name text not null,
  icon text,
  active boolean not null default true,
  sort_order int not null default 0
);

create index experience_categories_hotel_idx on experience_categories(hotel_id);

create table experiences (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  category_id uuid not null references experience_categories(id),
  -- Who actually runs it: null for a hotel-run activity, or a
  -- service_partners row (kind = 'experience_operator') for an external
  -- one -- same optionality as restaurants.partner_id, set directly by
  -- the admin UI (reuses createServicePartner/listServicePartners from
  -- Fase 0A, filtered to this kind) rather than a new linking flow.
  partner_id uuid references service_partners(id) on delete set null,
  name text not null,
  description text,
  duration_minutes int check (duration_minutes is null or duration_minutes > 0),
  -- The capacity a single date+time slot shares across every booking --
  -- null means "not tracked yet", same escape hatch service_partners.
  -- seats_indoor/outdoor already uses: confirm_experience_reservation
  -- below skips the capacity check entirely rather than treating null as
  -- zero.
  max_participants int check (max_participants is null or max_participants > 0),
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index experiences_hotel_idx on experiences(hotel_id);
create index experiences_partner_id_idx on experiences(partner_id);

create trigger experiences_set_updated_at
  before update on experiences
  for each row execute function set_updated_at();

alter table experience_categories enable row level security;
alter table experiences enable row level security;

create policy experience_categories_public_read on experience_categories for select to anon, authenticated
  using (active and hotel_has_module(hotel_id, 'experiences'));
create policy experience_categories_admin_write on experience_categories for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage'))
  with check (has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage'));

create policy experiences_public_read on experiences for select to anon, authenticated
  using (
    active
    and hotel_has_module(hotel_id, 'experiences')
    and exists (select 1 from experience_categories ec where ec.id = category_id and ec.active)
  );
create policy experiences_admin_write on experiences for all to authenticated
  using (
    has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
    and exists (select 1 from experience_categories ec where ec.id = category_id and ec.hotel_id = hotel_id)
  )
  with check (
    has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
    and exists (select 1 from experience_categories ec where ec.id = category_id and ec.hotel_id = hotel_id)
  );
-- The linked partner reads its own listing's name/description, same reason
-- restaurants_partner_read exists: needed to label a booking it's shown.
create policy experiences_partner_read on experiences for select to authenticated
  using (partner_id is not null and is_active_partner_user(partner_id));

grant select on experience_categories, experiences to anon;
grant select, insert, update, delete on experience_categories, experiences to authenticated;

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------
create table experience_reservation_requests (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id),
  experience_id uuid not null references experiences(id),
  stay_id uuid references stays(id),
  room_number text,
  guest_name text not null,
  party_size int not null check (party_size > 0),
  reservation_date date not null,
  reservation_time time not null,
  booking_reference text,
  confirmation_status text not null default 'pending'
    check (confirmation_status in ('pending', 'confirmed', 'declined', 'cancelled')),
  confirmation_note text,
  special_requests text,
  staff_notes text,
  source text not null default 'staff' check (source in ('staff', 'guest')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index experience_reservation_requests_hotel_idx
  on experience_reservation_requests(hotel_id, reservation_date);
create index experience_reservation_requests_experience_idx
  on experience_reservation_requests(experience_id);

create trigger experience_reservation_requests_set_updated_at
  before update on experience_reservation_requests
  for each row execute function set_updated_at();

alter table experience_reservation_requests enable row level security;

create policy experience_reservation_requests_staff on experience_reservation_requests for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'experiences.view'))
  with check (
    has_permission(legacy_hotel_property_id(hotel_id), 'experiences.view')
    and exists (select 1 from experiences e where e.id = experience_id and e.hotel_id = hotel_id)
  );
create policy experience_reservation_requests_partner_read on experience_reservation_requests for select to authenticated
  using (
    exists (
      select 1 from experiences e
      where e.id = experience_id and e.partner_id is not null and is_active_partner_user(e.partner_id)
    )
  );

grant select, insert, update, delete on experience_reservation_requests to authenticated;

-- ---------------------------------------------------------------------------
-- confirm_experience_reservation: the one write that both staff and a
-- linked partner use to decide a booking, enforcing max_participants --
-- same atomic shape as partner_respond_to_reservation (Fase 0A/3's own
-- hotfix for exactly this race), applied here from the start rather than
-- the raw-UPDATE-with-no-capacity-check path Dining's STAFF side still
-- has. Pooled per experience_id (not per partner): nothing here assumes
-- the same real-world activity is shared across more than one hotel's
-- listing the way a restaurant's seats are -- that pooling can be added
-- later exactly as restaurants' was, if a real case needs it.
-- ---------------------------------------------------------------------------
create function confirm_experience_reservation(
  p_request_id uuid,
  p_status text,
  p_note text default null
) returns experience_reservation_requests
language plpgsql security definer set search_path = public as $$
declare
  v_experience_id uuid;
  v_hotel_id uuid;
  v_partner_id uuid;
  v_reservation_date date;
  v_reservation_time time;
  v_party_size int;
  v_max_participants int;
  v_confirmed_party int;
  v_request experience_reservation_requests%rowtype;
begin
  if p_status not in ('confirmed', 'declined') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  select e.id, e.hotel_id, e.partner_id, e.max_participants,
         rr.reservation_date, rr.reservation_time, rr.party_size
    into v_experience_id, v_hotel_id, v_partner_id, v_max_participants,
         v_reservation_date, v_reservation_time, v_party_size
    from experience_reservation_requests rr
    join experiences e on e.id = rr.experience_id
    where rr.id = p_request_id;

  if v_experience_id is null then
    raise exception 'reservation_not_found' using errcode = '22023';
  end if;

  if not (
    (v_partner_id is not null and is_active_partner_user(v_partner_id))
    or has_permission(legacy_hotel_property_id(v_hotel_id), 'experiences.view')
  ) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_status = 'confirmed' and v_max_participants is not null then
    -- Serializes only concurrent confirmations for this exact
    -- experience+date+time -- a different slot, or a decline, never
    -- waits on this lock.
    perform pg_advisory_xact_lock(hashtextextended(v_experience_id::text || v_reservation_date::text || v_reservation_time::text, 0));

    select coalesce(sum(rr.party_size), 0) into v_confirmed_party
      from experience_reservation_requests rr
      where rr.experience_id = v_experience_id
        and rr.reservation_date = v_reservation_date
        and rr.reservation_time = v_reservation_time
        and rr.confirmation_status = 'confirmed'
        and rr.id <> p_request_id;

    if v_confirmed_party + v_party_size > v_max_participants then
      raise exception 'capacity_exceeded' using errcode = '23514';
    end if;
  end if;

  update experience_reservation_requests set
    confirmation_status = p_status,
    confirmation_note = p_note
  where id = p_request_id
    and confirmation_status not in ('confirmed', 'declined', 'cancelled')
  returning * into v_request;

  if not found then
    -- 22023, not 40001: some connection poolers/clients treat 40001 as a
    -- signal to silently retry the whole statement, which on a genuinely
    -- already-decided row just retries forever (confirmed empirically on
    -- partner_respond_to_reservation's own identical choice).
    raise exception 'already_decided' using errcode = '22023';
  end if;

  return v_request;
end;
$$;

revoke all on function confirm_experience_reservation(uuid, text, text) from public;
grant execute on function confirm_experience_reservation(uuid, text, text) to authenticated;

commit;
