begin;
create extension if not exists pgtap;
select plan(8);

-- ---------------------------------------------------------------------------
-- Fixtures: one entitled property, a manager (can configure) and a
-- receptionist (view only).
-- ---------------------------------------------------------------------------
insert into organizations (id, name, slug) values
  ('00000095-0000-0000-0000-000000000001', 'Budget Org', 'test-095-org');

insert into properties (id, organization_id, name, slug) values
  ('00000095-0000-0000-0000-000000000011', '00000095-0000-0000-0000-000000000001', 'Budget Property', 'budget-property');

insert into property_modules (property_id, module_id, enabled)
select '00000095-0000-0000-0000-000000000011', id, true from modules where slug = 'smart_inbox';

insert into auth.users (id, email) values
  ('00000095-0000-0000-0000-000000000041', 'reception-095@example.com'),
  ('00000095-0000-0000-0000-000000000042', 'manager-095@example.com');

insert into profiles (id, full_name) values
  ('00000095-0000-0000-0000-000000000041', 'Reception'),
  ('00000095-0000-0000-0000-000000000042', 'Manager');

insert into memberships (profile_id, property_id, organization_id, role_id, status)
select fixture.profile_id, '00000095-0000-0000-0000-000000000011', null, role.id, 'active'
from (values
  ('00000095-0000-0000-0000-000000000041'::uuid, 'receptionist'),
  ('00000095-0000-0000-0000-000000000042'::uuid, 'manager')
) as fixture(profile_id, role_slug)
join roles role on role.slug = fixture.role_slug;

insert into smart_inbox_settings (property_id) values ('00000095-0000-0000-0000-000000000011');

-- ---------------------------------------------------------------------------
-- Column exists, defaults to no limit, rejects a negative value
-- ---------------------------------------------------------------------------
select is(
  (select monthly_ai_budget_usd from smart_inbox_settings where property_id = '00000095-0000-0000-0000-000000000011'),
  null,
  'no budget limit by default'
);
select throws_ok(
  $$update smart_inbox_settings set monthly_ai_budget_usd = -5 where property_id = '00000095-0000-0000-0000-000000000011'$$,
  '23514', null,
  'a negative monthly budget is rejected'
);

-- ---------------------------------------------------------------------------
-- estimated_cost_usd is readable like the rest of smart_inbox_ai_usage
-- ---------------------------------------------------------------------------
insert into smart_inbox_ai_usage (property_id, model, input_tokens, output_tokens, estimated_cost_usd) values
  ('00000095-0000-0000-0000-000000000011', 'claude-opus-5-5', 1000, 200, 0.008);
select is(
  (select estimated_cost_usd from smart_inbox_ai_usage where property_id = '00000095-0000-0000-0000-000000000011'),
  0.008,
  'the cost estimated at recording time is stored'
);

-- ---------------------------------------------------------------------------
-- Manager can set a budget for their own property only; receptionist cannot
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claim.sub = '00000095-0000-0000-0000-000000000042';

select lives_ok(
  $$update smart_inbox_settings set monthly_ai_budget_usd = 25.5 where property_id = '00000095-0000-0000-0000-000000000011'$$,
  'manager can set a monthly AI budget'
);
select is(
  (select monthly_ai_budget_usd from smart_inbox_settings where property_id = '00000095-0000-0000-0000-000000000011'),
  25.5,
  'the budget is saved'
);
select ok(
  has_column_privilege('authenticated', 'public.smart_inbox_ai_usage', 'estimated_cost_usd', 'select'),
  'authenticated can read the estimated cost of a usage row'
);
select ok(
  not has_column_privilege('authenticated', 'public.smart_inbox_ai_usage', 'estimated_cost_usd', 'insert,update'),
  'authenticated cannot write usage cost directly -- only the Edge Functions record it'
);

set local request.jwt.claim.sub = '00000095-0000-0000-0000-000000000041';
update smart_inbox_settings set monthly_ai_budget_usd = 10 where property_id = '00000095-0000-0000-0000-000000000011';
reset role;
select is(
  (select monthly_ai_budget_usd from smart_inbox_settings where property_id = '00000095-0000-0000-0000-000000000011'),
  25.5,
  'a receptionist cannot change the monthly AI budget (RLS update policy matches no row, silently)'
);

select * from finish();
rollback;
