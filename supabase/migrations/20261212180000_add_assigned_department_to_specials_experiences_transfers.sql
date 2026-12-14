-- Detail-panel redesign follow-up: staff reviewing a Specials order,
-- Experiences reservation or Transfer request had no way to say which
-- internal team actually executes it, unlike Housekeeping's own
-- guest_requests (assigned_department, see 0001-era migrations) --
-- confirmed by the user as a real gap while reviewing the new panel
-- layout, scoped to exactly these three modules plus a Housekeeping UI
-- fix (tracked separately, no schema change there since the column
-- already exists).
--
-- Reuses the existing `department` enum (reception/housekeeping/
-- maintenance/porter) rather than inventing a new type -- same four
-- internal teams, same meaning, across every module that has this concept.
-- Nullable, no default: unlike guest_requests (where a request_category
-- always implies a department at creation), none of these three modules
-- has any such mapping today, so every existing row starts genuinely
-- unassigned ("Da assegnare" in the UI) rather than guessing a default
-- that would misrepresent rows nobody has actually routed yet.
--
-- Dining (restaurant_reservation_requests) is deliberately left out: a
-- reservation already routes to a specific restaurant, which is its own
-- "who handles this" -- an internal department on top of that would be a
-- second, competing answer to the same question, not a gap.

alter table special_orders
  add column assigned_department department;

alter table experience_reservation_requests
  add column assigned_department department;

alter table transfer_requests
  add column assigned_department department;
