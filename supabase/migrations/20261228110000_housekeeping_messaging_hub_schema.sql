-- Messaging hub, schema only: configurable-department channels + 1:1 direct
-- messages. UI (the standalone "Messaggi" module/nav entry in both apps,
-- moving the panel out of Housekeeping) is a separate, later step -- see
-- the proposal at https://claude.ai/artifact/CQCpxyzfGDJX48VCCZHT6M. Today's
-- Housekeeping "Messaggi" panel keeps working unchanged throughout.
--
-- CHANNELS: housekeeping_messages.target_department/sender_department (the
-- old 4-value enum) are kept, not dropped -- existing callers (apps/web's
-- MessaggiTab, apps/staff, the notify-housekeeping-message edge function)
-- go on writing/reading them exactly as today. Two new nullable
-- *_department_id columns point at the real, hotel-configurable
-- `departments` table instead, and a trigger keeps the enum and the id
-- column in sync in BOTH directions on insert -- so today's unchanged
-- callers get a usable department_id "for free", and nothing breaks before
-- the UI catches up. The one real gap this leaves: a message addressed to a
-- brand-new custom department (no legacy_key, e.g. a hotel-created "F&B")
-- has no enum equivalent, so target_department stays null, which
-- notify-housekeeping-message's current (unmodified) reading treats as
-- "a tutti" -- broadcasting push notifications instead of scoping them.
-- This can't happen today because nothing yet lets a caller target a
-- department_id with no legacy_key; the edge function needs this flag
-- before the UI work starts letting people do that.
--
-- DIRECT MESSAGES: the one genuinely new concept. A flat table, same shape
-- housekeeping_messages itself uses (no separate "thread" object) --
-- sender_id/recipient_id are auth.users ids, which already cover both
-- identity systems (a Core profile's id IS its auth.users id; a PIN
-- account's auth_user_id is too), so no identity-unification work was
-- needed to let the two systems message each other.

begin;

-- ---------------------------------------------------------------------------
-- Channels: department_id columns + enum<->id sync trigger
-- ---------------------------------------------------------------------------
alter table housekeeping_messages add column sender_department_id uuid references departments(id) on delete set null;
alter table housekeeping_messages add column target_department_id uuid references departments(id) on delete set null;

update housekeeping_messages hm
set sender_department_id = d.id
from departments d
where d.property_id = hm.property_id and d.legacy_key = hm.sender_department and hm.sender_department_id is null;

update housekeeping_messages hm
set target_department_id = d.id
from departments d
where d.property_id = hm.property_id and d.legacy_key = hm.target_department and hm.target_department_id is null;

create function housekeeping_messages_sync_department_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sender_department_id is null and new.sender_department is not null then
    select id into new.sender_department_id from departments where property_id = new.property_id and legacy_key = new.sender_department limit 1;
  elsif new.sender_department_id is not null and new.sender_department is null then
    select legacy_key into new.sender_department from departments where id = new.sender_department_id;
  end if;

  if new.target_department_id is null and new.target_department is not null then
    select id into new.target_department_id from departments where property_id = new.property_id and legacy_key = new.target_department limit 1;
  elsif new.target_department_id is not null and new.target_department is null then
    select legacy_key into new.target_department from departments where id = new.target_department_id;
  end if;

  return new;
end;
$$;

create trigger housekeeping_messages_sync_department_columns
  before insert on housekeeping_messages
  for each row execute function housekeeping_messages_sync_department_columns();

-- ---------------------------------------------------------------------------
-- Shared helper: which properties a person (Core or PIN) is actively staff
-- at. Used both to decide who can start a direct message with whom, and
-- will back the future "Messaggi" module's own property-scoped candidate
-- lists.
-- ---------------------------------------------------------------------------
create function staff_identity_property_ids(p_person_id uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.property_id
  from memberships m
  where m.profile_id = p_person_id and m.status = 'active' and m.property_id is not null
  union
  select lm.platform_property_id
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where sp.auth_user_id = p_person_id and sp.active;
$$;

revoke all on function staff_identity_property_ids(uuid) from public;
grant execute on function staff_identity_property_ids(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Direct messages: 1:1, hotel-wide (not gated on Housekeeping specifically
-- -- the proposal's point is replacing WhatsApp for the whole staff, not
-- just Housekeeping's own people).
-- ---------------------------------------------------------------------------
create table direct_messages (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  sender_id uuid not null,
  recipient_id uuid not null,
  body text not null check (char_length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint direct_messages_not_self check (sender_id <> recipient_id)
);

create index direct_messages_property_created_idx on direct_messages (property_id, created_at desc);
create index direct_messages_recipient_idx on direct_messages (recipient_id, created_at desc);
create index direct_messages_sender_idx on direct_messages (sender_id, created_at desc);
create index direct_messages_pair_idx on direct_messages (property_id, least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at desc);

alter table direct_messages enable row level security;

create policy direct_messages_select on direct_messages for select to authenticated
  using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));

create policy direct_messages_insert on direct_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and property_id in (select staff_identity_property_ids((select auth.uid())))
    and property_id in (select staff_identity_property_ids(recipient_id))
  );

-- Only the recipient can mark a message read, and only that column --
-- nobody may edit a sent message's own body.
create policy direct_messages_update_read on direct_messages for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

grant select, insert on direct_messages to authenticated;
grant update (read_at) on direct_messages to authenticated;

-- ---------------------------------------------------------------------------
-- direct_message_candidates: who the caller may start a direct message
-- with at a given property -- every other active Core member and PIN
-- staff member sharing that property, regardless of Housekeeping access.
-- ---------------------------------------------------------------------------
create function direct_message_candidates(p_property_id uuid)
returns table (person_id uuid, name text, kind text)
language sql stable security definer set search_path = public as $$
  select pr.id, pr.full_name, 'core'
  from memberships m
  join profiles pr on pr.id = m.profile_id
  where m.property_id = p_property_id
    and m.status = 'active'
    and m.profile_id <> (select auth.uid())
    and p_property_id in (select staff_identity_property_ids((select auth.uid())))
  union
  select sp.auth_user_id, sp.name, 'pin'
  from staff_profiles sp
  join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
  where lm.platform_property_id = p_property_id
    and sp.active
    and sp.auth_user_id <> (select auth.uid())
    and p_property_id in (select staff_identity_property_ids((select auth.uid())))
  order by 2;
$$;

revoke all on function direct_message_candidates(uuid) from public;
grant execute on function direct_message_candidates(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- direct_message_conversations: the caller's own inbox list at a property
-- -- one row per person they've exchanged messages with, most recent
-- first, with the unread count from that person.
-- ---------------------------------------------------------------------------
create function direct_message_conversations(p_property_id uuid)
returns table (other_person_id uuid, last_body text, last_created_at timestamptz, last_sender_id uuid, unread_count bigint)
language sql stable security definer set search_path = public as $$
  with mine as (
    select
      case when sender_id = (select auth.uid()) then recipient_id else sender_id end as other_person_id,
      body, created_at, sender_id, read_at
    from direct_messages
    where property_id = p_property_id
      and (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()))
  ),
  latest as (
    select distinct on (other_person_id) other_person_id, body as last_body, created_at as last_created_at, sender_id as last_sender_id
    from mine
    order by other_person_id, created_at desc
  ),
  unread as (
    select other_person_id, count(*) as unread_count
    from mine
    where sender_id <> (select auth.uid()) and read_at is null
    group by other_person_id
  )
  select l.other_person_id, l.last_body, l.last_created_at, l.last_sender_id, coalesce(u.unread_count, 0)
  from latest l
  left join unread u on u.other_person_id = l.other_person_id
  order by l.last_created_at desc;
$$;

revoke all on function direct_message_conversations(uuid) from public;
grant execute on function direct_message_conversations(uuid) to authenticated;

commit;
