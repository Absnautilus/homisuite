-- Fase 3 (Homisuite Roadmap, "Fase 3 -- Generalizzazione di Partner Hub"):
-- a hotel's commercial relationship with an external partner (contact
-- info, commission terms) moves off the dining-only
-- restaurant_operational_profiles and onto a generic table keyed by
-- service_partners -- the same identity that already lets one real
-- business be shared across hotels (20261121100000_service_partners.sql).
--
-- service_partners itself deliberately carries no hotel_id (one real
-- restaurant, one row, shared by every hotel that refers to it). The
-- commercial relationship is still per-hotel though -- hotel A's deal with
-- a restaurant can differ from hotel B's -- so this new table is keyed by
-- (service_partner_id, hotel_id), not by service_partner_id alone.
begin;

create table service_partner_terms (
  service_partner_id uuid not null references service_partners(id) on delete cascade,
  hotel_id uuid not null references hotels(id) on delete cascade,
  contact_phone text,
  contact_email text,
  contact_whatsapp text,
  preferred_contact_method text check (preferred_contact_method in ('phone', 'whatsapp', 'email')),
  contact_person text,
  commercial_agreement text not null default 'none'
    check (commercial_agreement in ('partner_commission', 'partner_no_commission', 'none')),
  commission_rate numeric(5, 2),
  commission_type text not null default 'percentage' check (commission_type in ('percentage', 'fixed_amount')),
  commission_basis text not null default 'total' check (commission_basis in ('per_guest', 'total')),
  booking_notes text,
  difficult_times text,
  last_verified_on date,
  updated_at timestamptz not null default now(),
  primary key (service_partner_id, hotel_id),
  constraint service_partner_terms_commission_rate_check check (
    commission_rate is null
    or (commission_type = 'percentage' and commission_rate >= 0 and commission_rate <= 100)
    or (commission_type = 'fixed_amount' and commission_rate >= 0)
  )
);

comment on table service_partner_terms is 'A hotel''s own commercial relationship with a service_partners row: contact info, commission terms. Generalizes restaurant_operational_profiles (dining-only) so a future partner kind (experience_operator, spa) needs no new table for this.';

create trigger service_partner_terms_set_updated_at
  before update on service_partner_terms
  for each row execute function set_updated_at();

grant select, insert, update, delete on service_partner_terms to authenticated;

alter table service_partner_terms enable row level security;

-- Same posture as restaurant_operational_profiles_admin_write: only staff
-- with dining.manage on the hotel, no anon/guest access at all. Simpler
-- than the old policy since hotel_id is now a column here directly,
-- rather than something to reach by joining through restaurants.
create policy service_partner_terms_admin_write on service_partner_terms for all to authenticated
  using (has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage'))
  with check (has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage'));

create policy service_partner_terms_platform_admin_read on service_partner_terms for select to authenticated
  using (platform_operational_read_allowed(legacy_hotel_property_id(hotel_id)));

-- Dining's admin UI lets a restaurant's commercial terms be entered before
-- anyone has gone to the separate "Account partner" screen to link one
-- explicitly (createServicePartner) -- so saving terms must be able to
-- provision the service_partners row itself rather than require that
-- extra step first. Security invoker: the same dining.manage that already
-- let the caller reach this restaurant also satisfies service_partners'
-- own has_permission_anywhere('dining.manage') and restaurants'
-- admin_write policy, so no elevated privilege is needed here.
create function ensure_restaurant_partner(p_restaurant_id uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_partner_id uuid;
  v_name text;
begin
  select partner_id, name into v_partner_id, v_name from restaurants where id = p_restaurant_id;
  if v_partner_id is not null then
    return v_partner_id;
  end if;
  insert into service_partners (kind, name) values ('restaurant', v_name) returning id into v_partner_id;
  update restaurants set partner_id = v_partner_id where id = p_restaurant_id;
  return v_partner_id;
end;
$$;

revoke all on function ensure_restaurant_partner(uuid) from public;
grant execute on function ensure_restaurant_partner(uuid) to authenticated;

-- Read side of the same restaurant_id -> (partner_id, hotel_id) bridge, for
-- RestaurantManagementSlideOver's initial load. A restaurant whose terms
-- were never saved (no partner_id yet, or no terms row for one that does
-- exist) simply returns zero rows -- the client already treats that as
-- "no profile yet" via .maybeSingle().
create function get_restaurant_operational_profile(p_restaurant_id uuid)
returns table (
  restaurant_id uuid, contact_phone text, contact_email text, contact_whatsapp text,
  preferred_contact_method text, contact_person text, commercial_agreement text,
  commission_rate numeric, commission_type text, commission_basis text,
  booking_notes text, difficult_times text, last_verified_on date
)
language sql stable security invoker set search_path = public as $$
  select p_restaurant_id, t.contact_phone, t.contact_email, t.contact_whatsapp,
    t.preferred_contact_method, t.contact_person, t.commercial_agreement,
    t.commission_rate, t.commission_type, t.commission_basis,
    t.booking_notes, t.difficult_times, t.last_verified_on
  from restaurants r
  join service_partner_terms t on t.service_partner_id = r.partner_id and t.hotel_id = r.hotel_id
  where r.id = p_restaurant_id;
$$;

revoke all on function get_restaurant_operational_profile(uuid) from public;
grant execute on function get_restaurant_operational_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Backfill: every restaurant that has operational data today but no
-- partner_id (empirically 17 of 31, confirmed live) gets its own
-- service_partners row, same as ensure_restaurant_partner would do lazily
-- -- done eagerly here so the data move below has somewhere to land.
-- ---------------------------------------------------------------------------
do $$
declare
  rec record;
  v_partner_id uuid;
begin
  for rec in
    select r.id, r.name from restaurants r
    join restaurant_operational_profiles rop on rop.restaurant_id = r.id
    where r.partner_id is null
  loop
    insert into service_partners (kind, name) values ('restaurant', rec.name) returning id into v_partner_id;
    update restaurants set partner_id = v_partner_id where id = rec.id;
  end loop;
end;
$$;

insert into service_partner_terms (
  service_partner_id, hotel_id, contact_phone, contact_email, contact_whatsapp, preferred_contact_method,
  contact_person, commercial_agreement, commission_rate, commission_type, commission_basis,
  booking_notes, difficult_times, last_verified_on, updated_at
)
select r.partner_id, r.hotel_id, rop.contact_phone, rop.contact_email, rop.contact_whatsapp, rop.preferred_contact_method,
  rop.contact_person, rop.commercial_agreement, rop.commission_rate, rop.commission_type, rop.commission_basis,
  rop.booking_notes, rop.difficult_times, rop.last_verified_on, rop.updated_at
from restaurant_operational_profiles rop
join restaurants r on r.id = rop.restaurant_id;

-- ---------------------------------------------------------------------------
-- save_restaurant_management: same external signature (so the frontend's
-- existing RPC call needs no change at all), now writing the commercial
-- side to service_partner_terms via ensure_restaurant_partner instead of
-- restaurant_operational_profiles.
--
-- Found live while verifying this migration: 20261116160000 added
-- p_category_id with `create or replace`, but that migration's own
-- comment already explains why that doesn't work -- Postgres treats an
-- added parameter as a distinct overload, not a replacement. It never
-- dropped the previous 28-arg version first, so both have been coexisting
-- live ever since, and any call omitting the trailing defaulted args
-- (exactly what RestaurantManagementSlideOver's p_category_id-aware caller
-- itself does NOT do, but anything else calling with fewer args would)
-- is ambiguous. Cleaned up here while already touching this function.
-- ---------------------------------------------------------------------------
drop function if exists public.save_restaurant_management(
  uuid, text, text, smallint, smallint, text, text, text, text, text[], boolean, int, text, text, text, boolean,
  text, text, text, text, text, text, numeric, text, text, date, text, text
);

create or replace function public.save_restaurant_management(
  p_restaurant_id uuid, p_name text, p_cuisine text, p_price_tier smallint, p_walk_minutes smallint,
  p_address text, p_website_url text, p_maps_url text, p_short_description text, p_guest_tags text[],
  p_is_recommended boolean, p_sort_order integer, p_concierge_description text, p_ideal_for text,
  p_guest_profile text, p_active boolean, p_contact_phone text, p_contact_email text, p_contact_whatsapp text,
  p_preferred_contact_method text, p_contact_person text, p_commercial_agreement text, p_commission_rate numeric,
  p_booking_notes text, p_difficult_times text, p_last_verified_on date,
  p_commission_type text default 'percentage'::text, p_commission_basis text default 'total'::text,
  p_category_id uuid default null
)
returns restaurants
language plpgsql
set search_path to 'public'
as $function$
declare
  v_restaurant restaurants%rowtype;
  v_partner_id uuid;
begin
  update restaurants set
    name = p_name,
    category_id = coalesce(p_category_id, category_id),
    cuisine = p_cuisine,
    price_tier = p_price_tier,
    walk_minutes = p_walk_minutes,
    address = p_address,
    website_url = p_website_url,
    maps_url = p_maps_url,
    short_description = p_short_description,
    guest_tags = coalesce(p_guest_tags, '{}'),
    is_recommended = p_is_recommended,
    sort_order = p_sort_order,
    concierge_description = p_concierge_description,
    ideal_for = p_ideal_for,
    guest_profile = p_guest_profile,
    active = p_active
  where id = p_restaurant_id
  returning * into v_restaurant;

  if v_restaurant.id is null then
    raise exception 'restaurant_not_found_or_forbidden' using errcode = '22023';
  end if;

  v_partner_id := ensure_restaurant_partner(p_restaurant_id);
  v_restaurant.partner_id := v_partner_id;

  insert into service_partner_terms (
    service_partner_id, hotel_id, contact_phone, contact_email, contact_whatsapp, preferred_contact_method,
    contact_person, commercial_agreement, commission_rate, commission_type, commission_basis,
    booking_notes, difficult_times, last_verified_on
  ) values (
    v_partner_id, v_restaurant.hotel_id, p_contact_phone, p_contact_email, p_contact_whatsapp, p_preferred_contact_method,
    p_contact_person, coalesce(p_commercial_agreement, 'none'), p_commission_rate,
    coalesce(p_commission_type, 'percentage'), coalesce(p_commission_basis, 'total'),
    p_booking_notes, p_difficult_times, p_last_verified_on
  )
  on conflict (service_partner_id, hotel_id) do update set
    contact_phone = excluded.contact_phone,
    contact_email = excluded.contact_email,
    contact_whatsapp = excluded.contact_whatsapp,
    preferred_contact_method = excluded.preferred_contact_method,
    contact_person = excluded.contact_person,
    commercial_agreement = excluded.commercial_agreement,
    commission_rate = excluded.commission_rate,
    commission_type = excluded.commission_type,
    commission_basis = excluded.commission_basis,
    booking_notes = excluded.booking_notes,
    difficult_times = excluded.difficult_times,
    last_verified_on = excluded.last_verified_on;

  return v_restaurant;
end;
$function$;

drop table restaurant_operational_profiles;

commit;
