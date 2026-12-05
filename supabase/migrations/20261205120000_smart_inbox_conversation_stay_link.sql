-- Fase 2 step 1 (Homisuite Roadmap, "Fase 2 — Smart Inbox"): a Smart Inbox
-- conversation gets a real FK to the guest's stay, alongside (not replacing
-- yet -- see that section's own note) the AI's existing stay_month guess.
-- Automatic resolution happens in the pipeline (applyTriage) only when
-- guest name + arrival/departure dates match exactly one stay at the
-- mapped hotel; ambiguous or no match leaves it for manual linking
-- (Fase 2 step 2's UI).
begin;

alter table smart_inbox_conversations
  add column stay_id uuid references stays(id) on delete set null;

-- A conversation's property and its linked stay's hotel must agree --
-- nothing else enforces this (RLS on smart_inbox_conversations only checks
-- property_id against the caller's own access, never the stay it points
-- at). Table-owner trigger, same as other cross-table invariants in this
-- schema; runs regardless of who writes stay_id (client or pipeline).
-- security definer: the caller (a receptionist, say) has no select on
-- legacy_property_mapping or on another hotel's stays -- same reason other
-- cross-table invariant triggers in this schema run as the table owner.
create function smart_inbox_conversations_stay_matches_property() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stay_id is not null then
    if not exists (
      select 1 from stays s
      join legacy_property_mapping m on m.legacy_hotel_id = s.hotel_id
      where s.id = new.stay_id and m.platform_property_id = new.property_id
    ) then
      raise exception 'stay_id does not belong to this conversation''s property' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger smart_inbox_conversations_stay_matches_property
  before insert or update of stay_id on smart_inbox_conversations
  for each row execute function smart_inbox_conversations_stay_matches_property();

revoke all on function smart_inbox_conversations_stay_matches_property() from public, anon, authenticated;

grant update (stay_id) on table smart_inbox_conversations to authenticated;

-- Pipeline-only (no grant to authenticated/anon, same posture as
-- backfill_staff_identity(): only ever called by the Edge Function's
-- service-role client). Matching is deliberately conservative: a
-- substring match on the normalized guest name against stays.guest_last_name
-- (the AI's guest.name is a full name, e.g. "Lukas Weber"; stays only ever
-- stores the surname) plus a date-range overlap when both dates are known.
-- Returns every candidate (capped at 5) so the caller can tell "exactly
-- one match" from "ambiguous" or "none" -- the overlap test is what lets it
-- disambiguate two stays of the same person that don't overlap in time.
create function smart_inbox_resolve_stay(
  p_property_id uuid, p_guest_name text, p_arrival_date date, p_departure_date date
) returns setof uuid
language sql stable set search_path = public as $$
  select s.id
  from stays s
  join legacy_property_mapping m on m.legacy_hotel_id = s.hotel_id
  where m.platform_property_id = p_property_id
    and p_guest_name is not null and btrim(p_guest_name) <> ''
    and normalize_guest_name(p_guest_name) like '%' || normalize_guest_name(s.guest_last_name) || '%'
    and (
      p_arrival_date is null or p_departure_date is null
      or (s.check_in_at::date <= p_departure_date and s.check_out_at::date >= p_arrival_date)
    )
  order by s.check_in_at desc
  limit 5;
$$;

revoke all on function smart_inbox_resolve_stay(uuid, text, date, date) from public, anon, authenticated;

commit;
