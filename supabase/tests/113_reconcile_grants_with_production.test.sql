-- 20261214170000_reconcile_grants_with_production: the client writes these
-- tables through column-level grants only, so these assertions pin the
-- columns the app actually writes. Losing one of them is exactly what
-- produced the "permission denied" that 20261127174455 covered up with
-- table-level grants.
begin;
create extension if not exists pgtap;
select plan(9);

select ok(
  has_column_privilege('authenticated', 'public.smart_inbox_templates', 'categories', 'insert')
  and has_column_privilege('authenticated', 'public.smart_inbox_templates', 'categories', 'update'),
  'templates.categories (added in 20261129150000) is writable, so creating and editing a template works'
);
select ok(
  has_column_privilege('authenticated', 'public.smart_inbox_settings', 'property_id', 'update'),
  'settings upsert can set its conflict key (PostgREST ON CONFLICT DO UPDATE includes it)'
);
select ok(
  has_column_privilege('authenticated', 'public.smart_inbox_agent_preferences', 'property_id', 'update')
  and has_column_privilege('authenticated', 'public.smart_inbox_agent_preferences', 'profile_id', 'update'),
  'agent preferences upsert can set its conflict keys'
);
select ok(
  not has_table_privilege('authenticated', 'public.smart_inbox_settings', 'update')
  and not has_table_privilege('authenticated', 'public.staff_profiles', 'update'),
  'no table-level UPDATE grant is left that would override the column lists'
);
select ok(
  has_column_privilege('authenticated', 'public.staff_profiles', 'active', 'update'),
  'staff_profiles.active stays writable (Housekeeping setStaffActive)'
);
select ok(
  not has_function_privilege('anon', (select min(oid) from pg_proc where proname = 'save_restaurant_management' and pronamespace = 'public'::regnamespace), 'EXECUTE')
  and has_function_privilege('authenticated', (select min(oid) from pg_proc where proname = 'save_restaurant_management' and pronamespace = 'public'::regnamespace), 'EXECUTE'),
  'save_restaurant_management is staff-only'
);
select is(
  (select count(*)::int from pg_proc where proname = 'platform_list_audit_log' and pronamespace = 'public'::regnamespace),
  1,
  'platform_list_audit_log has a single signature, so two-argument calls are not ambiguous'
);
select ok(
  has_table_privilege('anon', 'public.restaurants', 'select')
  and not has_table_privilege('anon', 'public.restaurants', 'insert,update,delete,truncate'),
  'anon keeps read-only access to the guest-facing catalog'
);

create table public._test113_default_privs_probe (id int);
select ok(
  not has_table_privilege('anon', 'public._test113_default_privs_probe', 'select,insert,update,delete,truncate'),
  'a new table gives anon nothing by default, as in production'
);
drop table public._test113_default_privs_probe;

select * from finish();
rollback;
