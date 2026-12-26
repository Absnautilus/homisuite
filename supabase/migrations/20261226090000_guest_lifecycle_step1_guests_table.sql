-- Step 1 of docs/guest-lifecycle.md: a guests table for contacts/consents,
-- plus the reservation fields the rest of that design needs (checked_out
-- status, guest_id link, file/email as first-class sources alongside
-- manual/opera). No UI, no auto-checkout job, no guest_sessions change yet
-- -- those are steps 2-4.
--
-- Scoped and gated exactly like reservations itself (same hotel_id +
-- current_staff_manages_front_desk() pattern, same default_hotel_id_from_
-- staff()/set_updated_at() triggers): guest identity is reception's to
-- manage, same as the reservation it belongs to. A more restrictive
-- permission for just the contact fields (email/phone), as docs/guest-
-- lifecycle.md notes, is deferred to the step-2 API/view layer -- there is
-- no finer-grained permission catalog to hang it on yet, and building one
-- unused is premature.

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id),
  full_name text not null,
  email text,
  phone text,
  locale text,
  marketing_consent boolean not null default false,
  stay_communications_consent boolean not null default true,
  consent_recorded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index guests_hotel_id_idx on public.guests (hotel_id);

alter table public.guests enable row level security;

create policy guests_select_front_desk on public.guests
  for select
  using (hotel_id = current_staff_hotel() and current_staff_manages_front_desk());

create policy guests_front_desk_write on public.guests
  for all
  using (hotel_id = current_staff_hotel() and current_staff_manages_front_desk())
  with check (hotel_id = current_staff_hotel() and current_staff_manages_front_desk());

create trigger guests_default_hotel
  before insert on public.guests
  for each row execute function default_hotel_id_from_staff();

create trigger guests_set_updated_at
  before update on public.guests
  for each row execute function set_updated_at();

-- reservation_status: upcoming -> checked_in -> checked_out (+ cancelled/
-- no_show, unchanged). The automatic upcoming/checked_in -> checked_out
-- transition at departure_date is step 3's scheduled job, not this
-- migration.
alter type reservation_status add value if not exists 'checked_out';

-- stay_source: manual/opera unchanged, file_import and email_import added
-- for the other two sources docs/guest-lifecycle.md describes (CSV/Excel
-- upload, and a PMS's own daily report read by Smart Inbox).
alter type stay_source add value if not exists 'file_import';
alter type stay_source add value if not exists 'email_import';

-- Nullable: a manual reservation may not have a linked guest yet (just a
-- surname), and a bulk file/email import may arrive before guest contact
-- details are known at all.
alter table public.reservations add column guest_id uuid references public.guests(id);

create index reservations_guest_id_idx on public.reservations (guest_id) where guest_id is not null;
