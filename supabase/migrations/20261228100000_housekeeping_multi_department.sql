-- Housekeeping — hotel-configurable reparti + multi-department membership.
--
-- Scope, deliberately narrow (explicit user decision): this touches ONLY
-- Housekeeping's own access-gating -- rooms/tickets/messaging (staff_profiles
-- .department, property_staff_details.housekeeping_department,
-- housekeeping_staff_roster(), housekeeping_message_recipient_profiles()).
-- It does NOT touch guest_requests' own queue (current_staff_department(),
-- current_staff_manages_front_desk() -- already migrated to a job-title-based
-- model in 20260917120000 and otherwise untouched here) nor Dining/Specials/
-- Experiences/Transfer's assigned_department-style routing, which all stay
-- single-department exactly as they are today.
--
-- Two things the "reparto" enum never let a hotel do, both asked for
-- explicitly:
--   1. a property defines its own reparti instead of being stuck with the
--      fixed housekeeping/reception/maintenance/porter list;
--   2. a person (or, as a default, a mansione) can belong to MORE THAN ONE
--      reparto at once -- e.g. a facchino who should see both Reception's
--      and Housekeeping's side of things.
--
-- Risk-minimizing shape, chosen on purpose:
--   - `departments` is pre-seeded per property with exactly today's four
--     enum values (same labels already used in MessaggiTab's
--     DEPARTMENT_LABELS), each tagged with its `legacy_key` -- so nothing
--     changes for anyone until a hotel actively adds/edits reparti.
--   - The old single-value columns (staff_profiles.department,
--     property_staff_details.housekeeping_department) are KEPT, not
--     dropped -- the new junction tables are backfilled 1:1 from them (a
--     safe, reliable mapping here, unlike request_category_job_titles'
--     deliberately-empty start in 20260917120000: there department and
--     job title are different, unrelated namespaces, but here every
--     existing department value maps onto exactly one pre-seeded
--     departments row by construction).
--   - job_title_departments is a SUGGESTED DEFAULT only (prefill
--     convenience when assigning a new person), never authoritative --
--     the person-level junction is what access checks actually read, so
--     nobody's access silently changes because their mansione's reparto
--     flags changed later.
--   - current_staff_department()/current_staff_manages_front_desk() and
--     everything outside Housekeeping are completely untouched.

begin;

-- ---------------------------------------------------------------------------
-- departments: the per-property reparto catalog.
-- ---------------------------------------------------------------------------
create table departments (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  -- Set only on the four rows pre-seeded below, from the old fixed enum.
  -- Lets existing Housekeeping code keep bridging to/from today's enum
  -- values; a reparto a hotel creates itself has no legacy_key at all.
  legacy_key department,
  active boolean not null default true,
  sort_order int not null default 0,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index departments_property_name_unique
  on departments (property_id, lower(trim(name)));
create unique index departments_property_legacy_key_unique
  on departments (property_id, legacy_key) where legacy_key is not null;
create index departments_property_idx on departments (property_id);

create trigger departments_set_updated_at
  before update on departments
  for each row execute function set_updated_at();

alter table departments enable row level security;

create policy departments_select on departments for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));
create policy departments_insert on departments for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy departments_update on departments for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy departments_delete on departments for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

grant select, insert, update, delete on departments to authenticated;

-- Pre-seed: every property gets today's four reparti, so nothing changes
-- for anyone until a hotel actively touches this screen.
insert into departments (property_id, name, legacy_key, sort_order)
select p.id, v.name, v.legacy_key, v.sort_order
from properties p
cross join (values
  ('Pulizie', 'housekeeping'::department, 0),
  ('Reception', 'reception'::department, 1),
  ('Manutenzione', 'maintenance'::department, 2),
  ('Facchino', 'porter'::department, 3)
) as v(name, legacy_key, sort_order)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- job_title_departments: which reparti a mansione belongs to, by default.
-- Suggestion/prefill only -- see header. Mirrors request_category_job_titles'
-- shape (20260917120000).
-- ---------------------------------------------------------------------------
create table job_title_departments (
  job_title_id uuid not null references property_job_titles(id) on delete cascade,
  department_id uuid not null references departments(id) on delete cascade,
  primary key (job_title_id, department_id)
);
create index job_title_departments_department_idx on job_title_departments (department_id);

alter table job_title_departments enable row level security;

create policy job_title_departments_select on job_title_departments for select to authenticated
  using (
    exists (
      select 1 from property_job_titles jt
      where jt.id = job_title_id
        and (has_permission(jt.property_id, 'housekeeping.view') or housekeeping_staff_property_access(jt.property_id))
    )
  );
create policy job_title_departments_write on job_title_departments for all to authenticated
  using (
    exists (select 1 from property_job_titles jt where jt.id = job_title_id and has_permission(jt.property_id, 'housekeeping.manage'))
  )
  with check (
    exists (select 1 from property_job_titles jt where jt.id = job_title_id and has_permission(jt.property_id, 'housekeeping.manage'))
  );

grant select, insert, delete on job_title_departments to authenticated;

-- ---------------------------------------------------------------------------
-- Person-level multi-department membership -- the authoritative source for
-- every access check. Two tables, mirroring the two separate identity
-- systems Housekeeping already bridges (see 20261218090000's own header).
-- ---------------------------------------------------------------------------
create table property_staff_departments (
  property_id uuid not null,
  profile_id uuid not null,
  department_id uuid not null references departments(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (property_id, profile_id, department_id),
  foreign key (property_id, profile_id) references property_staff_details(property_id, profile_id) on delete cascade
);
create index property_staff_departments_department_idx on property_staff_departments (department_id);

create table staff_profile_departments (
  staff_profile_id uuid not null references staff_profiles(id) on delete cascade,
  department_id uuid not null references departments(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (staff_profile_id, department_id)
);
create index staff_profile_departments_department_idx on staff_profile_departments (department_id);

alter table property_staff_departments enable row level security;
alter table staff_profile_departments enable row level security;

create policy property_staff_departments_select on property_staff_departments for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));
create policy property_staff_departments_write on property_staff_departments for all to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));

create policy staff_profile_departments_select on staff_profile_departments for select to authenticated
  using (
    exists (
      select 1 from staff_profiles sp
      join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
      where sp.id = staff_profile_id
        and (has_permission(lm.platform_property_id, 'housekeeping.view') or housekeeping_staff_property_access(lm.platform_property_id))
    )
  );
create policy staff_profile_departments_write on staff_profile_departments for all to authenticated
  using (
    exists (
      select 1 from staff_profiles sp
      join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
      where sp.id = staff_profile_id and has_permission(lm.platform_property_id, 'housekeeping.manage')
    )
  )
  with check (
    exists (
      select 1 from staff_profiles sp
      join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
      where sp.id = staff_profile_id and has_permission(lm.platform_property_id, 'housekeeping.manage')
    )
  );

grant select, insert, delete on property_staff_departments to authenticated;
grant select, insert, delete on staff_profile_departments to authenticated;

-- Backfill, 1:1, from the existing single-value columns -- safe here
-- because every value maps onto exactly one of the four pre-seeded rows.
insert into property_staff_departments (property_id, profile_id, department_id)
select psd.property_id, psd.profile_id, d.id
from property_staff_details psd
join departments d on d.property_id = psd.property_id and d.legacy_key = psd.housekeeping_department
where psd.housekeeping_department is not null
on conflict do nothing;

insert into staff_profile_departments (staff_profile_id, department_id)
select sp.id, d.id
from staff_profiles sp
join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
join departments d on d.property_id = lm.platform_property_id and d.legacy_key = sp.department
where sp.department is not null
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Helpers -- "does this person belong to the reparto with this legacy key",
-- used to widen today's equality checks to "any of my reparti" without
-- touching current_staff_department() (relied on outside Housekeeping).
-- ---------------------------------------------------------------------------
create function property_staff_in_department(p_property_id uuid, p_profile_id uuid, p_legacy_key department)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from property_staff_departments psd
    join departments d on d.id = psd.department_id
    where psd.property_id = p_property_id and psd.profile_id = p_profile_id and d.legacy_key = p_legacy_key
  );
$$;

create function staff_profile_in_department(p_staff_profile_id uuid, p_legacy_key department)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff_profile_departments spd
    join departments d on d.id = spd.department_id
    where spd.staff_profile_id = p_staff_profile_id and d.legacy_key = p_legacy_key
  );
$$;

revoke all on function property_staff_in_department(uuid, uuid, department) from public;
revoke all on function staff_profile_in_department(uuid, department) from public;
grant execute on function property_staff_in_department(uuid, uuid, department) to authenticated;
grant execute on function staff_profile_in_department(uuid, department) to authenticated;

-- ---------------------------------------------------------------------------
-- housekeeping_staff_roster(): same outward behavior today (housekeeping or
-- porter), but now via the junction, so a PIN account belonging to several
-- reparti (one of which is housekeeping/porter) still shows up correctly.
-- ---------------------------------------------------------------------------
create or replace function housekeeping_staff_roster(p_property_id uuid)
returns table (id uuid, name text, department department)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.name, sp.department
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where lm.platform_property_id = p_property_id
    and sp.active
    and (staff_profile_in_department(sp.id, 'housekeeping') or staff_profile_in_department(sp.id, 'porter'))
    and (
      has_permission(p_property_id, 'housekeeping.view')
      or housekeeping_staff_property_access(p_property_id)
    )
  order by sp.department, sp.name;
$$;

-- ---------------------------------------------------------------------------
-- housekeeping_message_recipient_profiles(): the first two branches now
-- match a department-targeted message if ANY of the person's reparti
-- matches, not just their single legacy value -- this is the actual
-- facchino-sees-both case for messaging (the one Housekeeping sub-area
-- "reparto" already gates). The third branch (any admin/manager-rank
-- membership, added in 20261227121000) is untouched -- it was never
-- department-scoped and isn't part of this change.
-- ---------------------------------------------------------------------------
create or replace function housekeeping_message_recipient_profiles(
  p_property_id uuid,
  p_target_department department default null,
  p_exclude_profile_id uuid default null
)
returns table (profile_id uuid)
language sql
security definer
stable
set search_path = public
as $$
  select psd.profile_id
  from property_staff_details psd
  where psd.property_id = p_property_id
    and psd.employment_status = 'active'
    and (p_target_department is null or property_staff_in_department(p_property_id, psd.profile_id, p_target_department))
    and (p_exclude_profile_id is null or psd.profile_id <> p_exclude_profile_id)
  union
  select sp.auth_user_id
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where lm.platform_property_id = p_property_id
    and sp.active
    and (p_target_department is null or staff_profile_in_department(sp.id, p_target_department))
    and (p_exclude_profile_id is null or sp.auth_user_id <> p_exclude_profile_id)
  union
  select mem.profile_id
  from memberships mem
  join roles r on r.id = mem.role_id
  join properties p on p.id = p_property_id
  where mem.status = 'active'
    and r.rank >= 30
    and (mem.property_id = p_property_id or mem.organization_id = p.organization_id)
    and (p_exclude_profile_id is null or mem.profile_id <> p_exclude_profile_id);
$$;

revoke all on function housekeeping_message_recipient_profiles(uuid, department, uuid) from public;
grant execute on function housekeeping_message_recipient_profiles(uuid, department, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- staff_my_context(): additive `departments text[]` output (every reparto's
-- legacy_key the caller belongs to, lower-cased to match today's enum
-- values) alongside the existing single `department` column, which stays
-- for callers that haven't been updated yet. Same drop+recreate pattern
-- every prior widening of a RETURNS TABLE function in this project used.
-- ---------------------------------------------------------------------------
drop function staff_my_context();

create function staff_my_context()
returns table (
  staff_id uuid,
  staff_name text,
  staff_role staff_role,
  department text,
  departments text[],
  hotel_id uuid,
  property_id uuid,
  property_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    sp.id,
    sp.name,
    sp.role,
    sp.department::text,
    coalesce(
      (
        select array_agg(d.legacy_key::text order by d.sort_order)
        from staff_profile_departments spd
        join departments d on d.id = spd.department_id
        where spd.staff_profile_id = sp.id and d.legacy_key is not null
      ),
      case when sp.department is not null then array[sp.department::text] else '{}'::text[] end
    ) as departments,
    sp.hotel_id,
    m.platform_property_id,
    p.name
  from staff_profiles sp
  join legacy_property_mapping m on m.legacy_hotel_id = sp.hotel_id
  join properties p on p.id = m.platform_property_id
  where sp.auth_user_id = auth.uid()
    and sp.active
  limit 1;
$$;

revoke all on function staff_my_context() from public;
grant execute on function staff_my_context() to authenticated;

commit;
