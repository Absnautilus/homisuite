-- Reception R4: Room Operations view.
--
-- Two pieces:
-- 1. room_exceptions -- the new exception flags the audit found nowhere in
--    the schema (early check-in, late check-out, VIP, room change,
--    out-of-service). Property_id-native, keyed by (property_id,
--    room_number, exception_date, exception_type) same weak-key convention
--    Housekeeping's own board already uses for rooms (no FK to rooms.id --
--    see housekeeping_room_tasks' own precedent). One row per exception per
--    room per operational day, so the same room can carry several
--    independent exceptions (e.g. VIP + late check-out) without them
--    overwriting each other.
-- 2. reception_room_board -- rooms (legacy hotel_id-scoped) joined with
--    today's Housekeeping status, bridged the same way
--    reception_today_summary already bridges stays/reservations: rooms'
--    own RLS (rooms_select_same_hotel) is hardcoded to the legacy
--    guest_requests staff_profiles bridge via current_staff_hotel(), so a
--    Core-identity-only Reception user can't read it directly. This RPC
--    resolves the legacy hotel itself and gates on
--    has_permission(property_id, 'reception.view') instead.

begin;

create table room_exceptions (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  room_number text not null,
  exception_date date not null default current_date,
  exception_type text not null check (exception_type in ('early_check_in', 'late_check_out', 'vip', 'room_change', 'out_of_service')),
  note text,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_by uuid references profiles(id) on delete set null,
  resolved_by uuid references profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, room_number, exception_date, exception_type)
);

create index room_exceptions_property_idx on room_exceptions(property_id, exception_date, status);

create trigger room_exceptions_set_updated_at before update on room_exceptions
  for each row execute function set_updated_at();

alter table room_exceptions enable row level security;

create policy room_exceptions_select on room_exceptions for select to authenticated
  using (has_permission(property_id, 'reception.view'));

create policy room_exceptions_insert on room_exceptions for insert to authenticated
  with check (has_permission(property_id, 'reception.manage'));

create policy room_exceptions_update on room_exceptions for update to authenticated
  using (has_permission(property_id, 'reception.manage'))
  with check (has_permission(property_id, 'reception.manage'));

create policy room_exceptions_delete on room_exceptions for delete to authenticated
  using (has_permission(property_id, 'reception.manage'));

grant select, insert on room_exceptions to authenticated;
grant update (note, status, resolved_by, resolved_at) on room_exceptions to authenticated;
grant delete on room_exceptions to authenticated;

comment on table room_exceptions is
  'Reception''s Camere view: early check-in/late check-out/VIP/room change/out-of-service flags, one row per room per operational day per exception type. No FK to rooms.id, same weak-key convention as housekeeping_room_tasks.';

create function reception_room_board(p_property_id uuid)
returns table (room_number text, zone text, hk_status text, hk_priority text, hk_do_not_disturb boolean)
language sql stable security definer set search_path = public as $$
  select r.room_number, r.zone, t.status, t.priority, t.do_not_disturb
  from legacy_property_mapping m
  join rooms r on r.hotel_id = m.legacy_hotel_id
  left join housekeeping_room_tasks t
    on t.property_id = p_property_id and t.room_number = r.room_number and t.task_date = current_date
  where m.platform_property_id = p_property_id
    and r.active
    and has_property_access(p_property_id)
    and has_permission(p_property_id, 'reception.view')
  order by r.room_number;
$$;

revoke all on function reception_room_board(uuid) from public;
grant execute on function reception_room_board(uuid) to authenticated;

comment on function reception_room_board(uuid) is
  'Reception''s Camere grid: rooms anagrafica + today''s Housekeeping status, bridged to the legacy hotel directly (not through staff_profiles) and gated on has_permission(property_id, ''reception.view'').';

commit;
