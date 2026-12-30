-- 20261230250000_housekeeping_calendar: activity rules, completion, access.
begin;
create extension if not exists pgtap;
select plan(15);

insert into organizations(id, name, slug) values ('11900000-0000-0000-0000-000000000001', 'Test calendar', 'test-calendar');
insert into properties(id, organization_id, name, slug) values
  ('11900000-0000-0000-0000-000000000002', '11900000-0000-0000-0000-000000000001', 'Property', 'calendar-a');
insert into auth.users(id) values
  ('11900000-0000-0000-0000-000000000010'),
  ('11900000-0000-0000-0000-000000000011'),
  ('11900000-0000-0000-0000-000000000012');
insert into profiles(id, full_name) values
  ('11900000-0000-0000-0000-000000000010', 'Manager'),
  ('11900000-0000-0000-0000-000000000011', 'Receptionist');
insert into memberships(profile_id, role_id, property_id, status)
select person.id, role.id, '11900000-0000-0000-0000-000000000002', 'active'
from (values
  ('11900000-0000-0000-0000-000000000010'::uuid, 'manager'),
  ('11900000-0000-0000-0000-000000000011'::uuid, 'receptionist')
) as person(id, role_slug)
join roles role on role.slug = person.role_slug;
insert into property_modules(property_id, module_id, enabled)
select '11900000-0000-0000-0000-000000000002', id, true from modules where slug = 'housekeeping'
on conflict (property_id, module_id) do update set enabled = true;

select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'housekeeping_calendar_activities'), 'activities are on realtime');
select ok(not has_function_privilege('anon', 'housekeeping_calendar_set_done(uuid, date, boolean)', 'execute'), 'anon cannot complete activities');

set local role authenticated;
set local request.jwt.claim.sub = '11900000-0000-0000-0000-000000000010';
select lives_ok($$insert into housekeeping_calendar_activities(id, property_id, kind, title, scheduled_date, recurrence)
  values ('11900000-0000-0000-0000-000000000020', '11900000-0000-0000-0000-000000000002', 'manutenzione', 'Boiler', '2027-01-10', 'monthly')$$, 'a manager plans a recurring activity');
select throws_ok($$insert into housekeeping_calendar_activities(property_id, kind, title, scheduled_date)
  values ('11900000-0000-0000-0000-000000000002', 'altro', 'X', '2027-01-10')$$, '23514', null, 'unknown kinds are refused');
select throws_ok($$insert into housekeeping_calendar_activities(property_id, kind, title, scheduled_date, room_number, area)
  values ('11900000-0000-0000-0000-000000000002', 'manutenzione', 'X', '2027-01-10', '101', 'Hall')$$, '23514', null, 'a room and an area together are refused');
select throws_ok($$insert into housekeeping_calendar_activities(property_id, kind, title, scheduled_date, recurrence_until)
  values ('11900000-0000-0000-0000-000000000002', 'manutenzione', 'X', '2027-01-10', '2027-02-10')$$, '23514', null, 'an end date needs a recurrence');
select housekeeping_calendar_set_done('11900000-0000-0000-0000-000000000020', '2027-01-10', true);
select housekeeping_calendar_set_done('11900000-0000-0000-0000-000000000020', '2027-02-10', true);
select housekeeping_calendar_set_done('11900000-0000-0000-0000-000000000020', '2027-01-10', true);
select is((select array_length(completed_dates, 1) from housekeeping_calendar_activities where id = '11900000-0000-0000-0000-000000000020'), 2, 'completing twice counts once');
select housekeeping_calendar_set_done('11900000-0000-0000-0000-000000000020', '2027-01-10', false);
select is((select completed_dates from housekeeping_calendar_activities where id = '11900000-0000-0000-0000-000000000020'), array['2027-02-10'::date], 'reopening removes only that date');

set local request.jwt.claim.sub = '11900000-0000-0000-0000-000000000011';
select is((select count(*) from housekeeping_calendar_activities), 1::bigint, 'a receptionist sees the calendar');
select throws_ok($$insert into housekeeping_calendar_activities(property_id, kind, title, scheduled_date)
  values ('11900000-0000-0000-0000-000000000002', 'manutenzione', 'X', '2027-01-10')$$, '42501', null, 'a receptionist cannot plan');
select throws_ok($$select housekeeping_calendar_set_done('11900000-0000-0000-0000-000000000020', '2027-01-10', true)$$, '42501', null, 'a receptionist cannot complete');

set local request.jwt.claim.sub = '11900000-0000-0000-0000-000000000012';
select is((select count(*) from housekeeping_calendar_activities), 0::bigint, 'an outsider sees nothing');
select throws_ok($$select housekeeping_calendar_set_done('11900000-0000-0000-0000-000000000020', '2027-01-10', true)$$, '42501', null, 'an outsider cannot complete');

set local request.jwt.claim.sub = '11900000-0000-0000-0000-000000000010';
select lives_ok($$delete from housekeeping_calendar_activities where id = '11900000-0000-0000-0000-000000000020'$$, 'a manager deletes');
select is((select count(*) from housekeeping_calendar_activities), 0::bigint, 'and it is gone');

select * from finish();
rollback;
