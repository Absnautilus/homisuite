-- Follow-up to 20261208090000 (Fase 5 step 4's own realtime fix for
-- Transfer): audited every subscribeToX/postgres_changes call across
-- apps/web, apps/partner and modules/housekeeping and found the same gap
-- on 20 more tables -- this project's supabase_realtime publication is
-- NOT for-all-tables (puballtables = false), and only
-- dining_categories/restaurants/guest_requests (plus this step's own
-- transfer_requests/transfers/transfer_routes) were ever registered,
-- apparently by hand via the dashboard rather than a migration (nothing
-- else in migration history touches the publication). Every one of these
-- 20 tables already has a live subscribeToX caller whose UI silently
-- never refreshes on another user's change -- registering them is purely
-- additive (RLS still applies to what each subscriber actually receives,
-- same trust model the already-registered tables already rely on).
begin;

alter publication supabase_realtime add table
  restaurant_reservation_requests,
  experience_categories, experiences, experience_reservation_requests,
  special_categories, specials, special_orders,
  rooms, stays,
  shift_planning_units, shift_codes, shift_unit_members, shift_rule_sets,
  shifts, shift_month_states, shift_unit_job_titles, shift_staff_profiles,
  staff_profiles, request_categories, request_types;

commit;
