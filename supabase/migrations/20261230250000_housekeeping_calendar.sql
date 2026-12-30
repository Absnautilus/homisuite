-- Housekeeping > Calendario: planned maintenance, deep cleans and property
-- checks, one-off or recurring.
--
-- One row per activity, not per occurrence: the app works out occurrences
-- from scheduled_date + recurrence, so a series never runs out and never
-- needs a job to extend it. completed_dates holds the occurrences done.
--
-- Deploy this before the web app that uses it.

begin;

create table housekeeping_calendar_activities (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  kind text not null check (kind in ('manutenzione', 'pulizia_profonda', 'check_struttura')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  -- Both null means the whole property.
  room_number text check (room_number is null or char_length(btrim(room_number)) between 1 and 20),
  area text check (area is null or char_length(btrim(area)) between 1 and 80),
  scheduled_date date not null,
  start_time time,
  recurrence text not null default 'none'
    check (recurrence in ('none', 'weekly', 'monthly', 'quarterly', 'semiannual', 'yearly')),
  recurrence_until date,
  completed_dates date[] not null default '{}',
  assigned_staff_id uuid references staff_profiles(id) on delete set null,
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint housekeeping_calendar_activities_location
    check (room_number is null or area is null),
  constraint housekeeping_calendar_activities_until
    check (recurrence_until is null or (recurrence <> 'none' and recurrence_until >= scheduled_date))
);

create index housekeeping_calendar_activities_property_idx
  on housekeeping_calendar_activities(property_id, scheduled_date);
create index housekeeping_calendar_activities_assignee_idx
  on housekeeping_calendar_activities(assigned_staff_id) where assigned_staff_id is not null;

create trigger housekeeping_calendar_activities_set_updated_at
  before update on housekeeping_calendar_activities
  for each row execute function set_updated_at();

-- Same rule as tickets (the assignee must be this property's staff), and
-- that function only reads property_id and assigned_staff_id.
create trigger housekeeping_calendar_activities_validate_staff_ref
  before insert or update of assigned_staff_id on housekeeping_calendar_activities
  for each row execute function housekeeping_maintenance_tickets_validate_staff_ref();

alter table housekeeping_calendar_activities enable row level security;

create policy housekeeping_calendar_activities_select on housekeeping_calendar_activities for select to authenticated
  using (has_permission(property_id, 'housekeeping.view'));
create policy housekeeping_calendar_activities_insert on housekeeping_calendar_activities for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_calendar_activities_update on housekeeping_calendar_activities for update to authenticated
  using (has_permission(property_id, 'housekeeping.manage'))
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_calendar_activities_delete on housekeeping_calendar_activities for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

revoke all on table housekeeping_calendar_activities from public, anon, authenticated;
grant select, delete on table housekeeping_calendar_activities to authenticated;
-- id and completed_dates are insertable so that undoing a delete restores
-- the same row, history included.
grant insert (
  id, property_id, kind, title, room_number, area, scheduled_date, start_time,
  recurrence, recurrence_until, completed_dates, assigned_staff_id, note
) on table housekeeping_calendar_activities to authenticated;
grant update (
  kind, title, room_number, area, scheduled_date, start_time,
  recurrence, recurrence_until, completed_dates, assigned_staff_id, note
) on table housekeeping_calendar_activities to authenticated;

-- One atomic update, so two people ticking different occurrences of the
-- same series don't overwrite each other. Security invoker: RLS decides.
create function housekeeping_calendar_set_done(p_activity_id uuid, p_date date, p_done boolean) returns void
language plpgsql security invoker set search_path = public as $$
begin
  update housekeeping_calendar_activities
  set completed_dates = case
    when p_done then array_append(array_remove(completed_dates, p_date), p_date)
    else array_remove(completed_dates, p_date)
  end
  where id = p_activity_id;
  if not found then
    raise exception 'activity not found, or not permitted' using errcode = '42501';
  end if;
end;
$$;

revoke all on function housekeeping_calendar_set_done(uuid, date, boolean) from public, anon;
grant execute on function housekeeping_calendar_set_done(uuid, date, boolean) to authenticated;

alter publication supabase_realtime add table housekeeping_calendar_activities;

comment on table housekeeping_calendar_activities is
  'Planned Housekeeping activities. Occurrences are derived from scheduled_date + recurrence; completed_dates lists the ones done.';

commit;
