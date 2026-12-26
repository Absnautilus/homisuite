-- Guest lifecycle step 4 (docs/guest-lifecycle.md): one personal link for
-- the whole trip, content keyed by the reservation's own phase
-- (upcoming/checked_in/checked_out = pre/in/post).
--
-- The doc's own wording -- "bind the session to the reservation ... check-in
-- does not mint a new session, it upgrades the existing one" -- describes
-- `guest_sessions` (docs/guest-access.md), but that table has never been
-- wired to anything: every real in-stay feature (requests, dining,
-- experiences, specials) runs on `guest_requests_guest_sessions`, a table
-- bound to `stay_id` (not nullable) that eighteen-plus migrations already
-- depend on. Reworking its binding for this one step would be a much
-- larger, riskier change than "step 4" of a staged rollout. This reaches
-- the same end for the guest -- one link, working before/during/after the
-- stay -- the safer way: a new, narrow table for the link itself, whose
-- only job is resolving a token to "which reservation, what phase". Once
-- checked in, it mints an ordinary, unmodified guest_requests_guest_sessions
-- row (exactly what guest_login already does) and hands the guest into the
-- existing, already-working in-stay app -- "upgrading" the link's
-- capability rather than literally reusing one session row.
begin;

create table reservation_guest_links (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hotels(id) on delete cascade,
  reservation_id uuid not null unique references reservations(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);

-- Same posture as guest_sessions (docs/guest-access.md): RLS locked all the
-- way down, no policy at all. Every access path is a SECURITY DEFINER
-- function below, each granted to exactly the role it needs.
alter table reservation_guest_links enable row level security;
revoke all on reservation_guest_links from public, anon, authenticated;

-- Staff side: mint (or regenerate -- the UI's "Copia link ospite" always
-- gets a fresh token, replacing any previous one for that reservation, the
-- same one-button-does-it idiom as everything else on this page) a link
-- for a reservation this profile can manage. Gated identically to the
-- reservations_core_reservations_manage_* RLS policies (step 2 migration).
create function create_reservation_guest_link(p_reservation_id uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hotel_id uuid;
  v_token text;
begin
  select hotel_id into v_hotel_id from reservations where id = p_reservation_id;
  if v_hotel_id is null then
    raise exception 'reservation_not_found';
  end if;
  if not profile_has_permission(auth.uid(), legacy_hotel_property_id(v_hotel_id), 'core.reservations.manage') then
    raise exception 'insufficient_privilege';
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  insert into reservation_guest_links (hotel_id, reservation_id, token_hash)
  values (v_hotel_id, p_reservation_id, encode(digest(v_token, 'sha256'), 'hex'))
  on conflict (reservation_id) do update set token_hash = excluded.token_hash, created_at = now();
  return v_token;
end;
$$;
revoke all on function create_reservation_guest_link(uuid) from public, anon;
grant execute on function create_reservation_guest_link(uuid) to authenticated;

-- Guest side, phase 1 of 2: resolve the link to curated reservation +
-- branding info, the same "security definer, anon-grantable, returns a
-- curated table" shape as get_transfer_tracking/resolve_hotel_guest_slug --
-- never a raw RLS-gated select, since anon has no business reading
-- reservations/hotels/properties directly.
create function resolve_reservation_link(p_token text) returns table(
  reservation_id uuid,
  guest_last_name text,
  confirmation_code text,
  arrival_date date,
  departure_date date,
  status reservation_status,
  room_number text,
  hotel_name text,
  hotel_guest_slug text,
  hotel_phone text,
  hotel_email text,
  hotel_website text,
  brand_color text,
  logo_path text
)
language sql stable security definer set search_path = public, extensions as $$
  select
    r.id, r.guest_last_name, r.confirmation_code, r.arrival_date, r.departure_date, r.status,
    rm.room_number, h.name, h.guest_slug,
    p.settings ->> 'phone', p.settings ->> 'publicEmail', p.settings ->> 'website',
    p.settings ->> 'brandColor',
    case when p.id is not null then p.id::text || '/logo.png' else null end
  from reservation_guest_links l
  join reservations r on r.id = l.reservation_id
  join hotels h on h.id = l.hotel_id
  left join rooms rm on rm.id = r.room_id
  left join legacy_property_mapping m on m.legacy_hotel_id = l.hotel_id
  left join properties p on p.id = m.platform_property_id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;
revoke all on function resolve_reservation_link(text) from public;
grant execute on function resolve_reservation_link(text) to anon;

-- Guest side, phase 2 of 2: once the reservation is checked_in, bridge the
-- link into the existing in-stay session mechanism -- identical shape to
-- guest_login's own token mint (20260827120900), just keyed by the link's
-- token instead of room+PIN, and only once a stay really exists and is
-- still active (mirrors guest_login's own `status = 'active'` guard).
create function mint_stay_session_from_reservation_link(p_token text, p_ip inet default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_reservation reservations%rowtype;
  v_token text;
begin
  select r.* into v_reservation
  from reservation_guest_links l
  join reservations r on r.id = l.reservation_id
  where l.token_hash = encode(digest(p_token, 'sha256'), 'hex');

  if v_reservation.id is null or v_reservation.status <> 'checked_in' or v_reservation.stay_id is null then
    return null;
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  insert into guest_requests_guest_sessions (stay_id, token_hash, expires_at, created_ip)
  select v_reservation.stay_id, encode(digest(v_token, 'sha256'), 'hex'), s.check_out_at, p_ip
  from stays s where s.id = v_reservation.stay_id and s.status = 'active';

  if not found then
    return null;
  end if;

  return v_token;
end;
$$;
revoke all on function mint_stay_session_from_reservation_link(text, inet) from public, authenticated;
grant execute on function mint_stay_session_from_reservation_link(text, inet) to anon;

commit;
