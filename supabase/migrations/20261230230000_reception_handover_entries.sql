-- Reception R3: Shift Handover engine's own table.
--
-- Property_id-native (same as Turni/Housekeeping-ops), gated on the
-- existing reception.view/reception.manage capabilities -- no new
-- permission needed, Consegne di turno is one of Reception's own
-- sub-views, not a separate module.
--
-- room_number/stay_id/request_id are deliberately loose references (no FK),
-- same reasoning as housekeeping_maintenance_tickets.origin_guest_request_id:
-- "keeping the two systems' data separate but user-linkable" -- stay_id in
-- particular would need the legacy hotel_id bridge to be a real FK (stays
-- is hotel_id-scoped), which is exactly the unification gap the Today
-- summary RPC's own comment already flags; a loose uuid here avoids
-- pulling that bridge into a brand new table.
--
-- No per-recipient read-receipt tracking in this pass (handover_entries has
-- a single status lifecycle, not a junction table) -- the design doc's own
-- permission matrix only asked for "legge"/"scrive", not an ack-by-person
-- audit trail; that can layer on later without touching this shape.

begin;

create table handover_entries (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  author_id uuid references profiles(id) on delete set null,
  shift_period text not null check (shift_period in ('mattina', 'pomeriggio', 'notte')),
  department text not null default 'reception' check (department in ('reception', 'housekeeping', 'maintenance', 'porter')),
  entry_type text not null default 'info' check (entry_type in ('info', 'task', 'alert')),
  priority text not null default 'media' check (priority in ('bassa', 'media', 'alta')),
  title text not null check (char_length(trim(title)) between 1 and 160),
  body text,
  room_number text,
  stay_id uuid,
  request_id uuid,
  due_at timestamptz,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  resolved_by uuid references profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index handover_entries_property_idx on handover_entries(property_id, status, created_at desc);

create trigger handover_entries_set_updated_at before update on handover_entries
  for each row execute function set_updated_at();

alter table handover_entries enable row level security;

create policy handover_entries_select on handover_entries for select to authenticated
  using (has_permission(property_id, 'reception.view'));

create policy handover_entries_insert on handover_entries for insert to authenticated
  with check (has_permission(property_id, 'reception.manage'));

create policy handover_entries_update on handover_entries for update to authenticated
  using (has_permission(property_id, 'reception.manage'))
  with check (has_permission(property_id, 'reception.manage'));

create policy handover_entries_delete on handover_entries for delete to authenticated
  using (has_permission(property_id, 'reception.manage'));

grant select, insert on handover_entries to authenticated;
grant update (
  shift_period, department, entry_type, priority, title, body, room_number,
  stay_id, request_id, due_at, status, resolved_by, resolved_at
) on handover_entries to authenticated;
grant delete on handover_entries to authenticated;

comment on table handover_entries is
  'Reception''s Consegne di turno: handwritten notes/tasks/alerts passed between shifts. room_number/stay_id/request_id are loose, unenforced references to other modules'' own records (see this migration''s own comment for why).';

commit;
