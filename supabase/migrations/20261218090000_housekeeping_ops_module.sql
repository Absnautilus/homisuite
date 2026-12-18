-- Housekeeping — module registration, checklist templates and the daily
-- room-cleaning board ("Camere di oggi"). See docs/architecture (mockup
-- discussion) for the full design; this migration covers Pulizia camera's
-- "Oggi" and "Checklist" views only. Manutenzione, Ordini e fornitori,
-- Mansionario and Calendario land in later migrations.
--
-- Core-native, the same shape as Smart Inbox/Turni
-- (20261107180000_smart_inbox_module.sql): every table carries
-- `property_id not null references properties(id)`, RLS calls
-- has_permission() directly for the manager/reception side, and no
-- legacy_hotel_id bridge is involved there. This migration creates NO
-- property_modules rows: every property starts without Housekeeping.
--
-- Unlike Smart Inbox/Turni, this module's hands-on work (ticking off a
-- checklist, starting/completing a room) is done by line staff --
-- cameriere ai piani, facchini -- who hold no Core role at all. They sign
-- in through the existing staff_profiles identity (hotel_id-keyed, the
-- same one Room Request's staff app uses), under department 'housekeeping'
-- or 'porter'. So every staff-writable table here gets a second RLS path
-- alongside has_permission(): current_staff_hotel_for_module('housekeeping')
-- (an existing, module-generic helper -- see guest_requests' use of
-- current_staff_hotel_for_module('guest_requests')), bridged back to
-- property_id through legacy_property_mapping via the small helper below.
-- The Manager view (apps/web, Core permissions) and the Cameriera/Facchino
-- views (a new standalone staff app, staff_profiles identity) are separate
-- frontends over the same rows.

begin;

-- ---------------------------------------------------------------------------
-- Module and capabilities
-- ---------------------------------------------------------------------------
insert into modules (slug, display_name, status, guest_facing)
values ('housekeeping', 'Housekeeping', 'in_development', false)
on conflict (slug) do update set display_name = excluded.display_name;

insert into permissions (slug, module_id)
select capability.slug, module.id
from modules module
cross join (values
  -- read today's room board, checklists, facility checks
  ('housekeeping.view'),
  -- assign priority/cameriera, edit checklist templates, manage facility
  -- checks, maintenance and suppliers (later sections)
  ('housekeeping.manage')
) as capability(slug)
where module.slug = 'housekeeping'
on conflict (slug) do update set module_id = excluded.module_id;

insert into role_permissions (role_id, permission_id)
select role.id, permission.id
from roles role
join permissions permission on true
where (role.slug, permission.slug) in (
  ('receptionist', 'housekeeping.view'),
  ('manager', 'housekeeping.view'),
  ('manager', 'housekeeping.manage'),
  ('property_admin', 'housekeeping.view'),
  ('property_admin', 'housekeeping.manage'),
  ('organization_admin', 'housekeeping.view'),
  ('organization_admin', 'housekeeping.manage')
)
on conflict (role_id, permission_id) do nothing;

-- ---------------------------------------------------------------------------
-- Staff-side access bridge (cameriere/facchini, no Core role)
-- ---------------------------------------------------------------------------
-- The property this staff member's hotel maps to, if and only if they're an
-- active Housekeeping staff_profiles row (current_staff_hotel_for_module
-- already requires property_modules.enabled for 'housekeeping'). Null for
-- anyone else, including a Core-only user with no staff_profiles row.
create function housekeeping_staff_property_access(p_property_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from legacy_property_mapping lm
    where lm.platform_property_id = p_property_id
      and lm.legacy_hotel_id = current_staff_hotel_for_module('housekeeping')
  );
$$;

revoke all on function housekeeping_staff_property_access(uuid) from public, anon;
grant execute on function housekeeping_staff_property_access(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Checklist templates ("Pulizia standard", "Suite", "Check-out profondo"…)
-- ---------------------------------------------------------------------------
create table housekeeping_checklist_templates (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  is_default boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_checklist_templates_property_id_id_key unique (property_id, id)
);

-- At most one default template per property (the one new rooms fall back to).
create unique index housekeeping_checklist_templates_one_default
  on housekeeping_checklist_templates(property_id) where is_default;
create index housekeeping_checklist_templates_property_idx
  on housekeeping_checklist_templates(property_id, sort_order);

create trigger housekeeping_checklist_templates_set_updated_at
  before update on housekeeping_checklist_templates
  for each row execute function set_updated_at();

create table housekeeping_checklist_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  template_id uuid not null,
  label text not null check (char_length(btrim(label)) between 1 and 200),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint housekeeping_checklist_items_template_fkey
    foreign key (property_id, template_id)
    references housekeeping_checklist_templates(property_id, id) on delete cascade
);

create index housekeeping_checklist_items_template_idx
  on housekeeping_checklist_items(template_id, sort_order);

-- Per-room exception: this room always uses a specific template (e.g. 307 →
-- "Suite") regardless of the property's default.
create table housekeeping_room_checklist_overrides (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  room_number text not null check (char_length(btrim(room_number)) between 1 and 20),
  template_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_room_checklist_overrides_room_key unique (property_id, room_number),
  constraint housekeeping_room_checklist_overrides_template_fkey
    foreign key (property_id, template_id)
    references housekeeping_checklist_templates(property_id, id) on delete cascade
);

create trigger housekeeping_room_checklist_overrides_set_updated_at
  before update on housekeeping_room_checklist_overrides
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------------
-- The daily room board: one row per room per day ("Camere di oggi")
-- ---------------------------------------------------------------------------
-- Room identity follows the rest of the platform's convention
-- (guest_requests.room_number, special_orders.room_number,
-- transfer_requests.room_number): a plain, RLS-trusted room_number, not a
-- foreign key into the legacy, hotel_id-keyed `rooms` table.
create table housekeeping_room_tasks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  room_number text not null check (char_length(btrim(room_number)) between 1 and 20),
  task_date date not null default current_date,
  status text not null default 'to_clean'
    check (status in ('to_clean', 'in_progress', 'cleaned', 'inspected')),
  priority text not null default 'media' check (priority in ('bassa', 'media', 'alta')),
  do_not_disturb boolean not null default false,
  clean_window_start time,
  clean_window_end time,
  -- A staff_profiles row (department 'housekeeping'), validated by trigger
  -- below against this row's own property -- see the note on
  -- housekeeping_room_tasks_validate_staff_refs.
  assigned_staff_id uuid references staff_profiles(id) on delete set null,
  checklist_template_id uuid,
  checked_item_ids uuid[] not null default '{}',
  started_at timestamptz,
  completed_at timestamptz,
  inspected_at timestamptz,
  inspected_by uuid references staff_profiles(id) on delete set null,
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_room_tasks_room_day_key unique (property_id, room_number, task_date),
  constraint housekeeping_room_tasks_template_fkey
    foreign key (property_id, checklist_template_id)
    references housekeeping_checklist_templates(property_id, id)
);

create index housekeeping_room_tasks_property_date_idx
  on housekeeping_room_tasks(property_id, task_date);
create index housekeeping_room_tasks_assignee_idx
  on housekeeping_room_tasks(assigned_staff_id) where assigned_staff_id is not null;

create trigger housekeeping_room_tasks_set_updated_at
  before update on housekeeping_room_tasks
  for each row execute function set_updated_at();

-- assigned_staff_id/inspected_by reference staff_profiles(id), which carries
-- no property_id of its own (it's hotel_id-keyed, pre-Core). Without this
-- check, nothing would stop a task from pointing at another hotel's staff
-- member, leaking their name into this property's board.
create function housekeeping_room_tasks_validate_staff_refs() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_expected_hotel uuid;
  v_staff_hotel uuid;
begin
  select lm.legacy_hotel_id into v_expected_hotel
  from legacy_property_mapping lm where lm.platform_property_id = new.property_id;

  if new.assigned_staff_id is not null then
    select sp.hotel_id into v_staff_hotel from staff_profiles sp where sp.id = new.assigned_staff_id;
    if v_staff_hotel is null or v_staff_hotel is distinct from v_expected_hotel then
      raise exception 'assigned_staff_id does not belong to this property''s staff';
    end if;
  end if;

  if new.inspected_by is not null then
    select sp.hotel_id into v_staff_hotel from staff_profiles sp where sp.id = new.inspected_by;
    if v_staff_hotel is null or v_staff_hotel is distinct from v_expected_hotel then
      raise exception 'inspected_by does not belong to this property''s staff';
    end if;
  end if;

  return new;
end;
$$;

create trigger housekeeping_room_tasks_validate_staff_refs
  before insert or update of assigned_staff_id, inspected_by on housekeeping_room_tasks
  for each row execute function housekeeping_room_tasks_validate_staff_refs();

-- Column grants alone can't separate the two writer tiers below (both a
-- manager and a cameriera are simply `authenticated` -- there's no separate
-- Postgres role per identity system), so this is the actual enforcement for
-- "staff may only move the hands-on-cleaning columns": a Housekeeping staff
-- member (no housekeeping.manage) may change status/checked_item_ids/
-- started_at/completed_at/inspected_at/inspected_by, never
-- priority/assignment/template/DND/window/note/identity -- those stay
-- exclusive to housekeeping_room_tasks_update_manager's RLS policy, backed
-- by this trigger's check.
create function housekeeping_room_tasks_guard_staff_columns() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if has_permission(new.property_id, 'housekeeping.manage') then
    return new;
  end if;
  if new.priority is distinct from old.priority
    or new.assigned_staff_id is distinct from old.assigned_staff_id
    or new.checklist_template_id is distinct from old.checklist_template_id
    or new.do_not_disturb is distinct from old.do_not_disturb
    or new.clean_window_start is distinct from old.clean_window_start
    or new.clean_window_end is distinct from old.clean_window_end
    or new.note is distinct from old.note
    or new.room_number is distinct from old.room_number
    or new.task_date is distinct from old.task_date
    or new.property_id is distinct from old.property_id
  then
    raise exception 'only housekeeping.manage may change assignment/priority/template fields';
  end if;
  return new;
end;
$$;

create trigger housekeeping_room_tasks_guard_staff_columns
  before update on housekeeping_room_tasks
  for each row execute function housekeeping_room_tasks_guard_staff_columns();

-- The housekeeping staff roster (for the assignment picker), scoped to
-- whichever property the caller is asking about -- either a Core user
-- authorized on it, or a Housekeeping staff member of that same hotel
-- (so a cameriera can see her colleagues to hand off a room, same
-- reasoning as smart_inbox_agents()).
create function housekeeping_staff_roster(p_property_id uuid)
returns table (id uuid, name text, department department)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.name, sp.department
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where lm.platform_property_id = p_property_id
    and sp.active
    and sp.department in ('housekeeping', 'porter')
    and (
      has_permission(p_property_id, 'housekeeping.view')
      or housekeeping_staff_property_access(p_property_id)
    )
  order by sp.department, sp.name;
$$;

revoke all on function housekeeping_staff_roster(uuid) from public, anon;
grant execute on function housekeeping_staff_roster(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table housekeeping_checklist_templates enable row level security;
alter table housekeeping_checklist_items enable row level security;
alter table housekeeping_room_checklist_overrides enable row level security;
alter table housekeeping_room_tasks enable row level security;

create policy housekeeping_checklist_templates_select on housekeeping_checklist_templates for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));
create policy housekeeping_checklist_templates_insert on housekeeping_checklist_templates for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_checklist_templates_update on housekeeping_checklist_templates for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_checklist_templates_delete on housekeeping_checklist_templates for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

create policy housekeeping_checklist_items_select on housekeeping_checklist_items for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));
create policy housekeeping_checklist_items_insert on housekeeping_checklist_items for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_checklist_items_update on housekeeping_checklist_items for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_checklist_items_delete on housekeeping_checklist_items for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

create policy housekeeping_room_checklist_overrides_select on housekeeping_room_checklist_overrides for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));
create policy housekeeping_room_checklist_overrides_insert on housekeeping_room_checklist_overrides for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_room_checklist_overrides_update on housekeeping_room_checklist_overrides for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_room_checklist_overrides_delete on housekeeping_room_checklist_overrides for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

create policy housekeeping_room_tasks_select on housekeeping_room_tasks for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));
-- Manager/reception: create tomorrow's board, assign priority/cameriera,
-- edit the checklist template in use, DND and the cleaning window.
create policy housekeeping_room_tasks_insert_manager on housekeeping_room_tasks for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_room_tasks_update_manager on housekeeping_room_tasks for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
-- Cameriera/facchino: work the room they're looking at -- tick checklist
-- items, start/complete/inspect. This policy only gates by hotel; which
-- columns they may actually change is enforced by the
-- housekeeping_room_tasks_guard_staff_columns trigger below.
create policy housekeeping_room_tasks_update_staff on housekeeping_room_tasks for update to authenticated
  using (housekeeping_staff_property_access(property_id))
  with check (housekeeping_staff_property_access(property_id));
create policy housekeeping_room_tasks_delete_manager on housekeeping_room_tasks for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on table
  housekeeping_checklist_templates, housekeeping_checklist_items,
  housekeeping_room_checklist_overrides, housekeeping_room_tasks
from public, anon, authenticated;

grant select on table
  housekeeping_checklist_templates, housekeeping_checklist_items,
  housekeeping_room_checklist_overrides, housekeeping_room_tasks
to authenticated;

grant insert (property_id, name, is_default, sort_order) on table housekeeping_checklist_templates to authenticated;
grant update (name, is_default, sort_order) on table housekeeping_checklist_templates to authenticated;
grant delete on table housekeeping_checklist_templates to authenticated;

grant insert (property_id, template_id, label, sort_order) on table housekeeping_checklist_items to authenticated;
grant update (label, sort_order) on table housekeeping_checklist_items to authenticated;
grant delete on table housekeeping_checklist_items to authenticated;

grant insert (property_id, room_number, template_id) on table housekeeping_room_checklist_overrides to authenticated;
grant update (template_id) on table housekeeping_room_checklist_overrides to authenticated;
grant delete on table housekeeping_room_checklist_overrides to authenticated;

grant insert (
  property_id, room_number, task_date, status, priority, do_not_disturb,
  clean_window_start, clean_window_end, assigned_staff_id, checklist_template_id, note
) on table housekeeping_room_tasks to authenticated;
-- Manager columns (priority/assignment/template/DND/window/note) and staff
-- columns (status/checklist progress/timestamps) are both reachable by
-- `authenticated` at the grant level: which rows a caller may update is
-- the RLS policies above, and which of these columns they may actually
-- change is housekeeping_room_tasks_guard_staff_columns (trigger, above).
grant update (
  priority, assigned_staff_id, checklist_template_id, do_not_disturb,
  clean_window_start, clean_window_end, note, status, checked_item_ids,
  started_at, completed_at, inspected_at, inspected_by
) on table housekeeping_room_tasks to authenticated;
grant delete on table housekeeping_room_tasks to authenticated;

comment on function housekeeping_staff_property_access(uuid) is
  'True when the caller is an active Housekeeping staff_profiles member (department housekeeping/porter) of this property''s hotel, via current_staff_hotel_for_module(''housekeeping''). The staff-side counterpart to has_permission() for this module.';
comment on table housekeeping_room_tasks is
  'One row per room per day: the "Camere di oggi" board. Written by managers/reception (Core permission) for assignment/priority, and by cameriere/facchini (staff_profiles) for the cleaning work itself.';

commit;
