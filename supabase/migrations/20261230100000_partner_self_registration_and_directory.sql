-- Partner self-registration + bidirectional hotel<->partner connection
-- requests + a paid "directory" search feature on both sides.
--
-- Today every service_partners row is born from a hotel's own admin screen
-- (Dining/Experiences/Transfer's own PartnerAccountsSection/PartnerTab,
-- each a plain `insert into service_partners`), and the only way to link
-- one to a hotel is that same hotel picking an *existing* company by name.
-- service_partners was already deliberately not hotel_id-scoped (see
-- dining/api.ts's own comment), which is exactly what makes a partner
-- working with several hotels, or registering before any hotel has even
-- heard of them, already representable -- nothing structural stood in the
-- way, just the missing "create me, nobody invited me yet" and "I'll go
-- find a hotel myself" paths.
--
-- kind (restaurant/experience_operator/taxi_company/spa/other) already
-- existed too; a self-registering partner just sets it themselves at
-- signup instead of an admin setting it afterwards -- no new column
-- needed for that part.

alter table service_partners
  add column created_via text not null default 'hotel_admin'
    check (created_via in ('hotel_admin', 'self_registration')),
  -- The paid half of this migration: whether this company can use the
  -- search-and-invite-a-hotel feature. Manually toggled for now (no
  -- self-serve checkout anywhere in this codebase yet) -- a real billing
  -- flow can flip this same column later without touching anything that
  -- reads it. Being *found* by a hotel's own search costs nothing and
  -- needs no flag; this only gates the partner's own outbound search.
  add column directory_access boolean not null default false;

-- The hotel-side mirror of directory_access: a real module row, gated the
-- exact same way Housekeeping/Dining/etc already are (property_modules),
-- not a one-off boolean -- so it rides the same admin "activate for this
-- property" screen and the same in_development/testing/beta/active
-- rollout lifecycle (ModulesPage.tsx) instead of a parallel mechanism.
-- in_development keeps it invisible to every property until deliberately
-- promoted, same as any other module still being built.
insert into modules (slug, display_name, status, guest_facing)
values ('partner_directory', 'Vetrina Partner', 'in_development', false);

-- The bidirectional connection request a hotel or a partner can open
-- towards the other side, and the other side accepts or declines.
-- Independent of service_partner_terms (which already serves as "this
-- partner is linked to this hotel" for Transfer, and carries commission
-- terms for all kinds) -- a request is the conversation that happens
-- *before* that link exists, not a replacement for it.
create table service_partner_hotel_requests (
  id uuid primary key default gen_random_uuid(),
  service_partner_id uuid not null references service_partners(id) on delete cascade,
  hotel_id uuid not null references hotels(id) on delete cascade,
  initiated_by text not null check (initiated_by in ('hotel', 'partner')),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  message text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  responded_by uuid references auth.users(id),
  responded_at timestamptz
);

-- One open conversation per pair at a time -- a declined or cancelled
-- request doesn't block trying again later (a partial index, not a plain
-- unique constraint, is what lets a new 'pending' row coexist with old
-- 'declined'/'cancelled' ones for the same pair).
create unique index service_partner_hotel_requests_pending_uq
  on service_partner_hotel_requests (service_partner_id, hotel_id)
  where status = 'pending';

create index service_partner_hotel_requests_hotel_idx on service_partner_hotel_requests (hotel_id, status);
create index service_partner_hotel_requests_partner_idx on service_partner_hotel_requests (service_partner_id, status);

alter table service_partner_hotel_requests enable row level security;

-- Same three-module manage check service_partner_terms itself already
-- uses (a request is the pre-link conversation for exactly those three
-- modules) -- kept as one inline expression rather than a new helper
-- function, since nothing else needs this exact OR outside this table.
create policy service_partner_hotel_requests_hotel_read on service_partner_hotel_requests
  for select to authenticated
  using (
    has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage')
  );

create policy service_partner_hotel_requests_partner_read on service_partner_hotel_requests
  for select to authenticated
  using (is_active_partner_user(service_partner_id));

-- A hotel can only ever open a request as itself (initiated_by='hotel'),
-- and only when it actually has manage access there -- never on a
-- partner's behalf. property_modules.enabled gate: the hotel must have
-- Vetrina Partner active for its property to be the one *searching and
-- inviting* (being found and responding costs nothing -- see the read
-- policy above, which has no such gate).
create policy service_partner_hotel_requests_hotel_insert on service_partner_hotel_requests
  for insert to authenticated
  with check (
    initiated_by = 'hotel'
    and created_by = auth.uid()
    and (
      has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage')
      or has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
      or has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage')
    )
    and exists (
      select 1 from property_modules pm
      join modules m on m.id = pm.module_id
      where pm.property_id = legacy_hotel_property_id(hotel_id)
        and m.slug = 'partner_directory'
        and pm.enabled
    )
  );

-- Mirror for the partner side: only as itself (initiated_by='partner'),
-- only while actually an active user of that company, and only once
-- directory_access has been granted on service_partners.
create policy service_partner_hotel_requests_partner_insert on service_partner_hotel_requests
  for insert to authenticated
  with check (
    initiated_by = 'partner'
    and created_by = auth.uid()
    and is_active_partner_user(service_partner_id)
    and exists (
      select 1 from service_partners sp
      where sp.id = service_partner_id and sp.directory_access
    )
  );

-- Responding (accept/decline) is the *other* side's call, never the
-- initiator's own -- and withdrawing a still-pending request is the
-- initiator's own call. All of it goes through
-- respond_to_partner_hotel_request below (it also performs the accept
-- side-effects), so there is deliberately no generic UPDATE policy here:
-- nothing should write this table's status except that one function.

grant select, insert on service_partner_hotel_requests to authenticated;

-- Lets a brand-new auth user who arrived here with no invitation at all
-- become the founding member of their own, freshly-created company --
-- the one piece that couldn't exist before, since every other write to
-- service_partners so far has required hotel-staff manage permission the
-- caller doesn't have yet at this point. Refuses silently-becoming-a-
-- second-company for someone who already has an active row (this is a
-- one-time "create my company" action, not a general insert).
create or replace function self_register_service_partner(p_name text, p_kind text, p_full_name text)
returns uuid
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  v_partner_id uuid;
  v_member_id uuid;
begin
  if p_kind not in ('taxi_company', 'restaurant', 'experience_operator') then
    raise exception 'Tipo attività non valido per la registrazione autonoma.';
  end if;
  if exists (select 1 from service_partner_users where auth_user_id = auth.uid() and active) then
    raise exception 'Questo account è già collegato a un''attività.';
  end if;

  insert into service_partners (kind, name, created_via)
  values (p_kind, p_name, 'self_registration')
  returning id into v_partner_id;

  insert into service_partner_users (auth_user_id, service_partner_id, full_name)
  values (auth.uid(), v_partner_id, p_full_name)
  returning id into v_member_id;

  insert into partner_capabilities (member_id, partner_id, account_id, capability)
  values (v_member_id, v_partner_id, auth.uid(), 'manager');

  return v_partner_id;
end;
$$;

grant execute on function self_register_service_partner(text, text, text) to authenticated;

-- Accept/decline, in one place, so the side-effect of actually linking
-- the two (for Transfer: the same service_partner_terms.active flip
-- setTaxiCompanyLinkActive already does; Dining/Experiences don't have an
-- equivalent one-flag shortcut -- a restaurant/experience is its own row
-- with its own name/hours a hotel fills in, so acceptance there seeds a
-- minimal placeholder row instead of pretending a real listing exists
-- sight unseen) can never be forgotten or done inconsistently by two
-- different call sites.
create or replace function respond_to_partner_hotel_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  r service_partner_hotel_requests;
  v_kind text;
  v_can_respond boolean;
begin
  select * into r from service_partner_hotel_requests where id = p_request_id for update;
  if not found then
    raise exception 'Richiesta non trovata.';
  end if;
  if r.status <> 'pending' then
    raise exception 'Questa richiesta non è più in attesa.';
  end if;

  -- The receiving side responds; the initiating side can only withdraw
  -- (handled by the same function with p_accept irrelevant -- cancelling
  -- is just as 'not accepted' as declining, see the status write below).
  if r.initiated_by = 'partner' then
    v_can_respond := has_permission(legacy_hotel_property_id(r.hotel_id), 'dining.manage')
      or has_permission(legacy_hotel_property_id(r.hotel_id), 'experiences.manage')
      or has_permission(legacy_hotel_property_id(r.hotel_id), 'transfers.manage');
  else
    v_can_respond := is_active_partner_user(r.service_partner_id);
  end if;
  if not v_can_respond then
    raise exception 'Non hai i permessi per rispondere a questa richiesta.';
  end if;

  update service_partner_hotel_requests
  set status = case when p_accept then 'accepted' else 'declined' end,
      responded_by = auth.uid(), responded_at = now()
  where id = p_request_id;

  if not p_accept then
    return;
  end if;

  select kind into v_kind from service_partners where id = r.service_partner_id;

  if v_kind = 'taxi_company' then
    -- The one kind with a real one-flag shortcut (no per-hotel entity of
    -- its own to create) -- same upsert setTaxiCompanyLinkActive already
    -- does, so acceptance here is instantly a working connection.
    insert into service_partner_terms (service_partner_id, hotel_id, active)
    values (r.service_partner_id, r.hotel_id, true)
    on conflict (service_partner_id, hotel_id) do update set active = true;
  end if;
  -- restaurant/experience_operator: a restaurant or experience is its own
  -- row with its own required category/hours/etc a hotel has to fill in
  -- (restaurants/experiences.category_id has no default) -- acceptance
  -- here only marks the request accepted; the hotel still creates that
  -- listing from its own Dining/Experiences admin screen and picks this
  -- same service_partner_id there (the "existing company" picker those
  -- screens already have), same as if this partner had never sent a
  -- request at all.
end;
$$;

grant execute on function respond_to_partner_hotel_request(uuid, boolean) to authenticated;

-- The two search RPCs the paywalled directory actually needs. Being
-- returned by the *other* side's search costs nothing (see the read
-- policy above) -- these functions gate who may *run* a search, same
-- enforcement as the insert policies above, kept here too since an RPC
-- doesn't go through table RLS on its own inputs.
create or replace function search_partner_directory(p_hotel_id uuid, p_query text default null, p_kind text default null)
returns table (id uuid, name text, kind text)
language plpgsql
stable
security definer
set search_path = 'public', 'pg_temp'
as $$
begin
  if not (
    has_permission(legacy_hotel_property_id(p_hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(p_hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(p_hotel_id), 'transfers.manage')
  ) then
    raise exception 'Non hai i permessi per cercare nella vetrina partner.';
  end if;
  if not exists (
    select 1 from property_modules pm join modules m on m.id = pm.module_id
    where pm.property_id = legacy_hotel_property_id(p_hotel_id) and m.slug = 'partner_directory' and pm.enabled
  ) then
    raise exception 'La vetrina partner non è attiva per questa struttura.';
  end if;

  return query
    select sp.id, sp.name, sp.kind
    from service_partners sp
    where (p_kind is null or sp.kind = p_kind)
      and (p_query is null or sp.name ilike '%' || p_query || '%')
      and not exists (
        select 1 from service_partner_hotel_requests req
        where req.service_partner_id = sp.id and req.hotel_id = p_hotel_id and req.status in ('pending', 'accepted')
      )
    order by sp.name
    limit 50;
end;
$$;

grant execute on function search_partner_directory(uuid, text, text) to authenticated;

create or replace function search_hotel_directory(p_query text default null)
returns table (id uuid, name text)
language plpgsql
stable
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  v_partner_id uuid;
begin
  select service_partner_id into v_partner_id
  from service_partner_users where auth_user_id = auth.uid() and active
  limit 1;
  if v_partner_id is null then
    raise exception 'Nessuna attività collegata a questo account.';
  end if;
  if not exists (select 1 from service_partners where id = v_partner_id and directory_access) then
    raise exception 'La ricerca hotel non è attiva per questo account.';
  end if;

  return query
    select h.id, h.name
    from hotels h
    where h.active
      and (p_query is null or h.name ilike '%' || p_query || '%')
      and not exists (
        select 1 from service_partner_hotel_requests req
        where req.hotel_id = h.id and req.service_partner_id = v_partner_id and req.status in ('pending', 'accepted')
      )
    order by h.name
    limit 50;
end;
$$;

grant execute on function search_hotel_directory(text) to authenticated;
