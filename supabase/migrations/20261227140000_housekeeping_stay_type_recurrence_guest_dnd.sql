-- Partenza vs Fermata for "Camere di oggi", checklist items with a
-- recurrence (change towels every day, sheets every 2 days, ...), and a
-- guest-facing "Non disturbare" toggle (guest.homisuite) that writes
-- straight into the same housekeeping_room_tasks row the staff board
-- reads. See apps/web/src/modules/housekeeping-ops/PuliziaCameraOggiTab.tsx
-- for the UI this backs.

begin;

-- ---------------------------------------------------------------------------
-- stay_type / stay_night on the daily room board
-- ---------------------------------------------------------------------------
alter table housekeeping_room_tasks
  add column stay_type text not null default 'departure' check (stay_type in ('departure', 'stayover')),
  add column stay_night int check (stay_night is null or stay_night >= 1),
  add constraint housekeeping_room_tasks_stay_night_matches_type
    check ((stay_type = 'stayover' and stay_night is not null) or (stay_type = 'departure' and stay_night is null));

comment on column housekeeping_room_tasks.stay_type is
  'departure: guest checks out today, full clean. stayover: guest stays another night, maintenance clean -- which checklist items apply depends on stay_night vs each item''s recurrence_every_days.';
comment on column housekeeping_room_tasks.stay_night is
  'Only set when stay_type = stayover: which night of the stay this is (1 = first night), used to decide which recurring checklist items are due today.';

-- ---------------------------------------------------------------------------
-- recurrence on checklist items ("ogni N giorni")
-- ---------------------------------------------------------------------------
alter table housekeeping_checklist_items
  add column recurrence_every_days int not null default 1 check (recurrence_every_days >= 1);

comment on column housekeeping_checklist_items.recurrence_every_days is
  'For a stayover task: due when stay_night % recurrence_every_days = 0. Ignored for a departure task, where every item is always due (full clean). 1 = every day.';

-- ---------------------------------------------------------------------------
-- Column grants for the two new room-task columns and the new item column
-- (same authenticated-at-the-grant-level/RLS-and-trigger-at-the-row-level
-- split the rest of this table already uses).
-- ---------------------------------------------------------------------------
grant insert (stay_type, stay_night) on table housekeeping_room_tasks to authenticated;
grant update (stay_type, stay_night) on table housekeeping_room_tasks to authenticated;
grant insert (recurrence_every_days) on table housekeeping_checklist_items to authenticated;
grant update (recurrence_every_days) on table housekeeping_checklist_items to authenticated;

-- ---------------------------------------------------------------------------
-- Widen the staff-columns guard: stay_type/stay_night join the
-- manager-only fields, and do_not_disturb gets one narrow carve-out for
-- guest_set_do_not_disturb() below (a guest flips their own room's DND
-- without holding housekeeping.manage -- nothing else this trigger guards
-- moves). The bypass is a transaction-local GUC that only that SECURITY
-- DEFINER function ever sets, right before its own upsert.
-- ---------------------------------------------------------------------------
create or replace function housekeeping_room_tasks_guard_staff_columns() returns trigger
language plpgsql security invoker set search_path = public as $$
declare
  v_dnd_changed boolean := new.do_not_disturb is distinct from old.do_not_disturb;
begin
  if has_permission(new.property_id, 'housekeeping.manage') then
    return new;
  end if;

  if v_dnd_changed and current_setting('app.guest_dnd_update', true) is distinct from 'on' then
    raise exception 'only housekeeping.manage may change assignment/priority/template fields';
  end if;

  if new.priority is distinct from old.priority
    or new.assigned_staff_id is distinct from old.assigned_staff_id
    or new.checklist_template_id is distinct from old.checklist_template_id
    or new.clean_window_start is distinct from old.clean_window_start
    or new.clean_window_end is distinct from old.clean_window_end
    or new.note is distinct from old.note
    or new.room_number is distinct from old.room_number
    or new.task_date is distinct from old.task_date
    or new.property_id is distinct from old.property_id
    or new.stay_type is distinct from old.stay_type
    or new.stay_night is distinct from old.stay_night
  then
    raise exception 'only housekeeping.manage may change assignment/priority/template fields';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- guest_set_do_not_disturb -- the guest-side RPC (anon, token-scoped to the
-- caller's own active stay, same guest_stay_from_token() every other
-- guest_requests RPC in 20260827120100_guest_requests_functions.sql uses).
-- Upserts today's room task (creating a placeholder if the manager hasn't
-- generated the board yet) so DND is visible in Pulizia camera right away,
-- classifying it departure/stayover the same way the staff board would.
-- ---------------------------------------------------------------------------
create function guest_set_do_not_disturb(p_token text, p_task_date date, p_enabled boolean)
returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_stay stays%rowtype;
  v_room_number text;
  v_property_id uuid;
  v_stay_type text;
  v_stay_night int;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  select r.room_number into v_room_number from rooms r where r.id = v_stay.room_id;

  select lm.platform_property_id into v_property_id
  from legacy_property_mapping lm
  where lm.legacy_hotel_id = v_stay.hotel_id
  limit 1;

  if v_property_id is null then
    -- Hotel not mapped to a Core property (or Housekeeping not enabled
    -- there) -- nothing to flag against, same "not available here"
    -- fallback apps/web's own Core bridge uses.
    raise exception 'housekeeping_not_available' using errcode = '22023';
  end if;

  if v_stay.check_out_at::date <= p_task_date then
    v_stay_type := 'departure';
    v_stay_night := null;
  else
    v_stay_type := 'stayover';
    v_stay_night := greatest(1, (p_task_date - v_stay.check_in_at::date) + 1);
  end if;

  -- Scoped to this transaction only (set_config's third arg) -- cleared the
  -- moment this function's own upsert below commits.
  perform set_config('app.guest_dnd_update', 'on', true);

  insert into housekeeping_room_tasks (property_id, room_number, task_date, do_not_disturb, stay_type, stay_night)
  values (v_property_id, v_room_number, p_task_date, p_enabled, v_stay_type, v_stay_night)
  on conflict (property_id, room_number, task_date)
  do update set do_not_disturb = excluded.do_not_disturb;

  update guest_requests_guest_sessions set last_seen_at = now()
    where token_hash = encode(digest(p_token, 'sha256'), 'hex');

  return p_enabled;
end;
$$;

revoke all on function guest_set_do_not_disturb(text, date, boolean) from public;
grant execute on function guest_set_do_not_disturb(text, date, boolean) to anon;

-- ---------------------------------------------------------------------------
-- guest_stay_info widened with the room's current DND flag for p_task_date
-- (defaults to today) -- same drop+recreate every prior widening of this
-- function used, since a function's return type can't change via CREATE OR
-- REPLACE. Carries forward every column 20260916130000 (the latest prior
-- widening) defined.
-- ---------------------------------------------------------------------------
drop function guest_stay_info(text);

create function guest_stay_info(p_token text, p_task_date date default current_date) returns table(
  room_number text,
  guest_last_name text,
  check_out_at timestamptz,
  hotel_name text,
  hotel_phone text,
  hotel_address text,
  hotel_email text,
  hotel_check_out_time text,
  hotel_wifi_network text,
  hotel_wifi_password text,
  hotel_breakfast_hours text,
  hotel_bar_hours text,
  hotel_brand_color text,
  hotel_logo_path text,
  hotel_logo_updated_at text,
  hotel_website text,
  do_not_disturb boolean
)
language sql security definer stable set search_path = public, extensions as $$
  select
    r.room_number,
    s.guest_last_name,
    s.check_out_at,
    h.name,
    p.settings ->> 'phone',
    p.settings ->> 'address',
    p.settings ->> 'publicEmail',
    p.settings ->> 'checkOutTime',
    p.settings ->> 'wifiNetwork',
    p.settings ->> 'wifiPassword',
    p.settings ->> 'breakfastHours',
    p.settings ->> 'barHours',
    p.settings ->> 'brandColor',
    case when p.id is not null then p.id::text || '/logo.png' else null end,
    p.settings ->> 'logoUpdatedAt',
    p.settings ->> 'website',
    coalesce(t.do_not_disturb, false)
  from guest_requests_guest_sessions gs
  join stays s on s.id = gs.stay_id
  join rooms r on r.id = s.room_id
  join hotels h on h.id = s.hotel_id
  left join legacy_property_mapping m on m.legacy_hotel_id = h.id
  left join properties p on p.id = m.platform_property_id
  left join housekeeping_room_tasks t
    on t.property_id = p.id and t.room_number = r.room_number and t.task_date = p_task_date
  where gs.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and gs.revoked_at is null
    and gs.expires_at > now()
    and s.status = 'active'
    and now() < s.check_out_at
  limit 1;
$$;

revoke all on function guest_stay_info(text, date) from public;
grant execute on function guest_stay_info(text, date) to anon;

commit;
