-- 20261208110000_realtime_publication_audit (follow-up to Fase 5 step 4's
-- own 20261208090000): confirms every table with a live subscribeToX
-- caller across apps/web, apps/partner and modules/housekeeping is
-- registered on supabase_realtime -- see the migration's own header for
-- how this list was derived (grep for every postgres_changes call).
begin;
create extension if not exists pgtap;
select plan(20);

select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'restaurant_reservation_requests'), 'restaurant_reservation_requests is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'experience_categories'), 'experience_categories is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'experiences'), 'experiences is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'experience_reservation_requests'), 'experience_reservation_requests is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'special_categories'), 'special_categories is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'specials'), 'specials is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'special_orders'), 'special_orders is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'rooms'), 'rooms is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stays'), 'stays is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shift_planning_units'), 'shift_planning_units is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shift_codes'), 'shift_codes is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shift_unit_members'), 'shift_unit_members is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shift_rule_sets'), 'shift_rule_sets is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shifts'), 'shifts is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shift_month_states'), 'shift_month_states is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shift_unit_job_titles'), 'shift_unit_job_titles is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shift_staff_profiles'), 'shift_staff_profiles is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'staff_profiles'), 'staff_profiles is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'request_categories'), 'request_categories is registered');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'request_types'), 'request_types is registered');

select * from finish();
rollback;
