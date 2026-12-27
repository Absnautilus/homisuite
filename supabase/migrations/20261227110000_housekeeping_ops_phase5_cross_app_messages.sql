-- housekeeping-ops UX proposal, phase 5 REVISED: the "Camera pronta"/"frasi
-- pronte" built earlier today used Realtime Broadcast scoped to
-- staff.homisuite.com's own React client -- which never reaches reception,
-- since reception only ever has an app.homisuite.com (Core/memberships)
-- account, never a staff_profiles one. Fixed by moving to a real,
-- persisted, cross-app channel: a message row both apps can read via the
-- SAME RLS predicates housekeeping_room_tasks already uses
-- (has_permission(...,'housekeeping.view') for Core, housekeeping_staff_
-- property_access(...) for staff_profiles), subscribed to via ordinary
-- postgres_changes (which crosses app/origin boundaries for free -- unlike
-- Broadcast, there is no topic to coordinate between two codebases) and
-- delivered as a native push via the device_push_subscriptions/VAPID
-- mechanism notify-request-event already uses for guest_requests, so a
-- message actually reaches reception even with neither app's tab focused.
--
-- department already exists as one enum, shared by staff_profiles.department
-- and property_staff_details.housekeeping_department -- reused as-is here,
-- so a message's target lines up with both account kinds without casts.
begin;

create table housekeeping_messages (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  room_number text,
  sender_profile_id uuid not null,
  sender_name text not null,
  sender_department department,
  -- null = property-wide ("a tutti"); set = addressed to one department.
  -- Not a privacy boundary (see the select policy below) -- everyone with
  -- housekeeping access reads the same shared log, same "equivalenza fra
  -- viste" principle as the rest of this feature; it only narrows who gets
  -- pushed, and who apps/staff's own simplified alert banner surfaces to.
  target_department department,
  body text not null,
  kind text not null default 'free' check (kind in ('free', 'canned', 'system')),
  created_at timestamptz not null default now()
);

create index housekeeping_messages_property_created_idx on housekeeping_messages (property_id, created_at desc);

alter table housekeeping_messages enable row level security;

grant select, insert on housekeeping_messages to authenticated;

create policy housekeeping_messages_select
  on housekeeping_messages for select to authenticated
  using (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id));

create policy housekeeping_messages_insert
  on housekeeping_messages for insert to authenticated
  with check (
    sender_profile_id = (select auth.uid())
    and (has_permission(property_id, 'housekeeping.view') or housekeeping_staff_property_access(property_id))
  );

-- Cross-device/cross-app unread tracking for app.homisuite's shell bell --
-- apps/staff keeps its existing transient alert-banner UX (no badge, no
-- read state: same low-digital-literacy posture as its other alerts), so
-- this is Core-side only.
create table housekeeping_message_reads (
  profile_id uuid not null,
  property_id uuid not null,
  last_read_at timestamptz not null default now(),
  primary key (profile_id, property_id)
);

alter table housekeeping_message_reads enable row level security;

grant select, insert, update on housekeeping_message_reads to authenticated;

create policy housekeeping_message_reads_own
  on housekeeping_message_reads for all to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

-- Recipient resolution for push, mirroring housekeeping_push_recipient_
-- profiles' shape but without its on_duty gate: that one is specific to
-- guest_requests' shift model (and per its own comment, on_duty tracking
-- for operatore rows is itself a legacy/deprecated input), which doesn't
-- fit a message that isn't tied to anyone's shift. Every active staff
-- member in scope gets it, Core and staff_profiles alike.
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
    and (p_target_department is null or psd.housekeeping_department = p_target_department)
    and (p_exclude_profile_id is null or psd.profile_id <> p_exclude_profile_id)
  union
  select sp.auth_user_id
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where lm.platform_property_id = p_property_id
    and sp.active
    and (p_target_department is null or sp.department = p_target_department)
    and (p_exclude_profile_id is null or sp.auth_user_id <> p_exclude_profile_id);
$$;

revoke all on function housekeeping_message_recipient_profiles(uuid, department, uuid) from public;
grant execute on function housekeeping_message_recipient_profiles(uuid, department, uuid) to service_role;

create or replace function notify_housekeeping_message_webhook()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://flyedzqqdrxxtxchoeer.supabase.co/functions/v1/notify-housekeeping-message',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZseWVkenFxZHJ4eHR4Y2hvZWVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc4OTUwNTQsImV4cCI6MjEwMzQ3MTA1NH0.c6z6VldYjWf-ITHgAh1bhBHAaoc75uP1jlZo-E0YdTo'
    ),
    body := jsonb_build_object('record', to_jsonb(NEW))
  );
  return NEW;
end;
$$;

create trigger housekeeping_messages_notify_after_insert
  after insert on housekeeping_messages
  for each row execute function notify_housekeeping_message_webhook();

commit;
