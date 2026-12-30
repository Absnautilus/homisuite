-- Reception R7: Lost & Found.
--
-- A genuinely shared entity (unlike handover_entries/room_exceptions/
-- incidents, which are Reception's own): Housekeeping registers finds from
-- its own module, Reception manages guest contact/custody/return, and both
-- read the same single history. RLS reflects that split directly --
-- select/insert accept EITHER module's own permission, update/delete
-- require Reception's (custody/contact/return is explicitly Reception's
-- job per the brief, not Housekeeping's).
--
-- property_id-native, room_number loose (same weak-key convention as
-- housekeeping_room_tasks -- no FK to rooms.id). stay_id is also loose, for
-- the case an item is later matched to the guest who lost it.
--
-- This migration ships the shared table + Reception's own full tab.
-- Housekeeping's own quick-register entry point (from Pulizia camera/Oggi)
-- is deliberately deferred to its own follow-up pass rather than edited
-- into that file here -- PuliziaCameraOggiTab.tsx is a large, already-
-- shipped, actively-used production component, and the brief's actual
-- schema/permission requirement ("un'unica cronologia condivisa") is fully
-- met by this table and its RLS working for a housekeeping.manage caller
-- today; only the UI entry point on that side is still to come. Same
-- risk-scoping decision as the Smart Inbox stay-link extraction earlier
-- this session (shared data layer now, UI-of-record touched later).

begin;

create table lost_found_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  description text not null check (char_length(trim(description)) between 1 and 200),
  room_number text,
  found_location text,
  found_by uuid references profiles(id) on delete set null,
  found_at timestamptz not null default now(),
  storage_location text,
  stay_id uuid,
  guest_contact_note text,
  status text not null default 'in_custodia' check (status in ('in_custodia', 'contattato', 'restituito', 'smaltito')),
  returned_to text,
  returned_at timestamptz,
  returned_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index lost_found_items_property_idx on lost_found_items(property_id, status, found_at desc);

create trigger lost_found_items_set_updated_at before update on lost_found_items
  for each row execute function set_updated_at();

alter table lost_found_items enable row level security;

create policy lost_found_items_select on lost_found_items for select to authenticated
  using (has_permission(property_id, 'reception.view') or has_permission(property_id, 'housekeeping.view'));

create policy lost_found_items_insert on lost_found_items for insert to authenticated
  with check (has_permission(property_id, 'reception.manage') or has_permission(property_id, 'housekeeping.manage'));

create policy lost_found_items_update on lost_found_items for update to authenticated
  using (has_permission(property_id, 'reception.manage'))
  with check (has_permission(property_id, 'reception.manage'));

create policy lost_found_items_delete on lost_found_items for delete to authenticated
  using (has_permission(property_id, 'reception.manage'));

grant select, insert on lost_found_items to authenticated;
grant update (storage_location, guest_contact_note, status, returned_to, returned_at, returned_by, stay_id) on lost_found_items to authenticated;
grant delete on lost_found_items to authenticated;

comment on table lost_found_items is
  'Shared Lost & Found history: Housekeeping registers finds (housekeeping.manage), Reception manages contact/custody/return (reception.manage), both read it (reception.view or housekeeping.view).';

commit;
