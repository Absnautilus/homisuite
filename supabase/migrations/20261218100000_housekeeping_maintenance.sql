-- Housekeeping — Manutenzione section: maintenance tickets, optionally
-- linked to a Room Request guest request tagged 'maintenance' (origin,
-- read-only link -- see the original design note: "keeping the two
-- systems' data separate but user-linkable"). Same property_id-native
-- shape and staff/manager dual RLS path as
-- 20261218090000_housekeeping_ops_module.sql; read that migration's
-- header for the full reasoning.
--
-- Unlike housekeeping_room_tasks, claiming a ticket ("Prendi in carico")
-- IS the staff action here -- there's no manager pre-assignment step in
-- the mockup -- so assigned_staff_id is staff-writable, not manager-only.
-- Creating a ticket (title/priority/location/origin) stays manager-only,
-- matching the mockup's "+ Nuovo ticket" being a Manager-view action.
--
-- Photo attachments (the mockup's ticket photo strip) need a Storage
-- bucket and are deliberately out of this migration -- ticket workflow
-- first, uploads as a follow-up.

begin;

create table housekeeping_maintenance_tickets (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  room_number text check (room_number is null or char_length(btrim(room_number)) between 1 and 20),
  area text check (area is null or char_length(btrim(area)) between 1 and 80),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  priority text not null default 'media' check (priority in ('bassa', 'media', 'urgente')),
  status text not null default 'segnalato' check (status in ('segnalato', 'in_corso', 'risolto')),
  assigned_staff_id uuid references staff_profiles(id) on delete set null,
  -- A guest_requests row (hotel_id-keyed, pre-Core) tagged
  -- assigned_department = 'maintenance'. Deliberately no foreign key
  -- (same cross-domain reasoning as room_number elsewhere) and no tenant-
  -- validation trigger either, unlike assigned_staff_id: guest_requests
  -- carries its own mature RLS, so resolving this id client-side can
  -- never surface another hotel's request -- the worst case of a wrong
  -- id here is a dangling reference, not a leak.
  origin_guest_request_id uuid,
  note text not null default '' check (char_length(note) <= 1000),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_maintenance_tickets_location
    check (room_number is not null or area is not null)
);

create index housekeeping_maintenance_tickets_property_idx
  on housekeeping_maintenance_tickets(property_id, status, created_at desc);
create index housekeeping_maintenance_tickets_assignee_idx
  on housekeeping_maintenance_tickets(assigned_staff_id) where assigned_staff_id is not null;

create trigger housekeeping_maintenance_tickets_set_updated_at
  before update on housekeeping_maintenance_tickets
  for each row execute function set_updated_at();

create function housekeeping_maintenance_tickets_validate_staff_ref() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_expected_hotel uuid;
  v_staff_hotel uuid;
begin
  if new.assigned_staff_id is null then
    return new;
  end if;
  select lm.legacy_hotel_id into v_expected_hotel
  from legacy_property_mapping lm where lm.platform_property_id = new.property_id;
  select sp.hotel_id into v_staff_hotel from staff_profiles sp where sp.id = new.assigned_staff_id;
  if v_staff_hotel is null or v_staff_hotel is distinct from v_expected_hotel then
    raise exception 'assigned_staff_id does not belong to this property''s staff';
  end if;
  return new;
end;
$$;

revoke all on function housekeeping_maintenance_tickets_validate_staff_ref() from public, anon, authenticated;

create trigger housekeeping_maintenance_tickets_validate_staff_ref
  before insert or update of assigned_staff_id on housekeeping_maintenance_tickets
  for each row execute function housekeeping_maintenance_tickets_validate_staff_ref();

-- Same reasoning as housekeeping_room_tasks_guard_staff_columns: column
-- grants alone can't separate manager-only fields (title/priority/
-- location/origin) from the staff-writable work fields (status/
-- assigned_staff_id/note/resolved_at), since both writer tiers are
-- simply `authenticated`.
create function housekeeping_maintenance_tickets_guard_staff_columns() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if has_permission(new.property_id, 'housekeeping.manage') then
    return new;
  end if;
  if new.title is distinct from old.title
    or new.priority is distinct from old.priority
    or new.room_number is distinct from old.room_number
    or new.area is distinct from old.area
    or new.origin_guest_request_id is distinct from old.origin_guest_request_id
    or new.property_id is distinct from old.property_id
  then
    raise exception 'only housekeeping.manage may change title/priority/location/origin';
  end if;
  return new;
end;
$$;

revoke all on function housekeeping_maintenance_tickets_guard_staff_columns() from public, anon, authenticated;

create trigger housekeeping_maintenance_tickets_guard_staff_columns
  before update on housekeeping_maintenance_tickets
  for each row execute function housekeeping_maintenance_tickets_guard_staff_columns();

-- The "+ Nuovo ticket" origin picker: open Room Request guest requests
-- tagged maintenance for this property's hotel, not yet linked to a
-- ticket. Same access shape as housekeeping_staff_roster -- Core
-- permission or Housekeeping staff membership, either can create/see the
-- link -- but ticket creation itself stays manager-only via the table's
-- own RLS insert policy below.
create function housekeeping_maintenance_origin_candidates(p_property_id uuid)
returns table (id uuid, room_number text, note text, request_type_name text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select gr.id, gr.room_number, gr.note, rt.name, gr.created_at
  from guest_requests gr
  join legacy_property_mapping lm on lm.legacy_hotel_id = gr.hotel_id
  left join request_types rt on rt.id = gr.request_type_id
  where lm.platform_property_id = p_property_id
    and gr.assigned_department = 'maintenance'
    and gr.archived_at is null
    and not exists (
      select 1 from housekeeping_maintenance_tickets t
      where t.origin_guest_request_id = gr.id
    )
    and (
      has_permission(p_property_id, 'housekeeping.manage')
      or housekeeping_staff_property_access(p_property_id)
    )
  order by gr.created_at desc
  limit 50;
$$;

revoke all on function housekeeping_maintenance_origin_candidates(uuid) from public, anon;
grant execute on function housekeeping_maintenance_origin_candidates(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table housekeeping_maintenance_tickets enable row level security;

create policy housekeeping_maintenance_tickets_select on housekeeping_maintenance_tickets for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));
create policy housekeeping_maintenance_tickets_insert on housekeeping_maintenance_tickets for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_maintenance_tickets_update on housekeeping_maintenance_tickets for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage') or housekeeping_staff_property_access(property_id))
  with check (has_permission(property_id, 'housekeeping.manage') or housekeeping_staff_property_access(property_id));
create policy housekeeping_maintenance_tickets_delete on housekeeping_maintenance_tickets for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

revoke all on table housekeeping_maintenance_tickets from public, anon, authenticated;
grant select on table housekeeping_maintenance_tickets to authenticated;
grant insert (
  property_id, room_number, area, title, priority, origin_guest_request_id, note
) on table housekeeping_maintenance_tickets to authenticated;
grant update (
  title, priority, room_number, area, origin_guest_request_id,
  status, assigned_staff_id, note, resolved_at
) on table housekeeping_maintenance_tickets to authenticated;
grant delete on table housekeeping_maintenance_tickets to authenticated;

alter publication supabase_realtime add table housekeeping_maintenance_tickets;

comment on table housekeeping_maintenance_tickets is
  'Manutenzione tickets. title/priority/room_number/area/origin_guest_request_id are manager-only (housekeeping.manage); status/assigned_staff_id/note/resolved_at are also writable by Housekeeping staff (claiming/resolving a ticket) -- enforced by housekeeping_maintenance_tickets_guard_staff_columns.';

commit;
