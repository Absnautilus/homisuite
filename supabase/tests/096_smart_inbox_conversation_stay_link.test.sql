-- Fase 2 step 1 (Homisuite Roadmap, "Fase 2 -- Smart Inbox"): a conversation
-- can be linked to the guest's stay (smart_inbox_conversations.stay_id),
-- gated by a trigger that keeps the link inside the conversation's own
-- property, plus the pipeline-only smart_inbox_resolve_stay() matcher that
-- the Edge Function uses to resolve it automatically.
begin;
create extension if not exists pgtap;
select plan(10);

insert into hotels (id, name, timezone, active) values
  ('00000096-0000-0000-0000-00000000ff01', 'Inbox Stay Hotel A', 'Europe/Rome', true),
  ('00000096-0000-0000-0000-00000000ff02', 'Inbox Stay Hotel B', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

select platform_property_id as core_property_a from legacy_property_mapping where legacy_hotel_id = '00000096-0000-0000-0000-00000000ff01' \gset
select platform_property_id as core_property_b from legacy_property_mapping where legacy_hotel_id = '00000096-0000-0000-0000-00000000ff02' \gset

insert into property_modules (property_id, module_id, enabled)
select p.id, m.id, true
from (values (:'core_property_a'::uuid), (:'core_property_b'::uuid)) as p(id)
cross join modules m
where m.slug = 'smart_inbox';

insert into auth.users (id) values ('00000096-0000-0000-0000-000000000a01');
insert into profiles (id, full_name) values ('00000096-0000-0000-0000-000000000a01', 'Inbox Reception 096');
insert into memberships (profile_id, property_id, role_id, status)
select '00000096-0000-0000-0000-000000000a01', :'core_property_a'::uuid, r.id, 'active'
from roles r where r.slug = 'receptionist';

insert into rooms (id, hotel_id, room_number) values
  ('00000096-0000-0000-0000-00000000aa01', '00000096-0000-0000-0000-00000000ff01', '101'),
  ('00000096-0000-0000-0000-00000000aa02', '00000096-0000-0000-0000-00000000ff02', '101');

-- S1: the match the pipeline should find. S2: same guest, same hotel, but a
-- stay that does not overlap the dates the AI extracted -- proves the
-- overlap check (not just the name) disambiguates. S3: same guest, same
-- dates, but a different hotel -- proves resolution and the write-time
-- trigger both stay inside one property.
insert into stays (id, hotel_id, room_id, guest_last_name, check_in_at, check_out_at) values
  ('00000096-0000-0000-0000-00000000b001', '00000096-0000-0000-0000-00000000ff01', '00000096-0000-0000-0000-00000000aa01', 'Weber', '2026-01-10', '2026-01-15'),
  ('00000096-0000-0000-0000-00000000b002', '00000096-0000-0000-0000-00000000ff01', '00000096-0000-0000-0000-00000000aa01', 'Weber', '2025-07-01', '2025-07-05'),
  ('00000096-0000-0000-0000-00000000b003', '00000096-0000-0000-0000-00000000ff02', '00000096-0000-0000-0000-00000000aa02', 'Weber', '2026-01-10', '2026-01-15');

insert into smart_inbox_conversations (id, property_id, guest_address, guest_name) values
  ('00000096-0000-0000-0000-00000000c001', :'core_property_a'::uuid, 'weber@guest.example', 'Lukas Weber');

select ok(
  has_column_privilege('authenticated', 'public.smart_inbox_conversations', 'stay_id', 'update'),
  'staff can link a conversation to a stay'
);

select throws_ok(
  $$update smart_inbox_conversations set stay_id = '00000096-0000-0000-0000-00000000b003'
    where id = '00000096-0000-0000-0000-00000000c001'$$,
  '23514', null,
  'a conversation cannot be linked to another property''s stay'
);

set local role authenticated;
set local request.jwt.claim.sub = '00000096-0000-0000-0000-000000000a01';

select lives_ok(
  $$update smart_inbox_conversations set stay_id = '00000096-0000-0000-0000-00000000b001'
    where id = '00000096-0000-0000-0000-00000000c001'$$,
  'staff links a conversation to a stay of its own hotel'
);
select is(
  (select stay_id from smart_inbox_conversations where id = '00000096-0000-0000-0000-00000000c001'),
  '00000096-0000-0000-0000-00000000b001'::uuid,
  'the link is stored'
);

select throws_ok(
  format($$select smart_inbox_resolve_stay(%L::uuid, 'Lukas Weber', '2026-01-10'::date, '2026-01-15'::date)$$, :'core_property_a'),
  '42501', null,
  'the resolver is pipeline-only: staff cannot call it directly'
);

reset role;

select is(
  (select array_agg(id) from smart_inbox_resolve_stay(:'core_property_a'::uuid, 'Lukas Weber', '2026-01-10'::date, '2026-01-15'::date) as resolved(id)),
  array['00000096-0000-0000-0000-00000000b001'::uuid],
  'full name + matching dates resolve to exactly the one overlapping stay, not the other stay of the same guest'
);
select is(
  (select array_agg(x.id order by s.check_in_at desc)
   from smart_inbox_resolve_stay(:'core_property_a'::uuid, 'Weber', null::date, null::date) as x(id)
   join stays s on s.id = x.id),
  array['00000096-0000-0000-0000-00000000b001'::uuid, '00000096-0000-0000-0000-00000000b002'::uuid],
  'with no dates to disambiguate, a surname match returns every candidate stay of that property'
);
select is(
  (select count(*)::int from smart_inbox_resolve_stay(:'core_property_a'::uuid, 'Nessuno', null::date, null::date)),
  0,
  'no match when the guest name does not appear in any stay''s surname'
);
select is(
  (select array_agg(id) from smart_inbox_resolve_stay(:'core_property_b'::uuid, 'Lukas Weber', '2026-01-10'::date, '2026-01-15'::date) as resolved(id)),
  array['00000096-0000-0000-0000-00000000b003'::uuid],
  'resolution stays inside the conversation''s own property'
);
select is(
  (select count(*)::int from smart_inbox_resolve_stay(:'core_property_a'::uuid, null, null::date, null::date)),
  0,
  'a null guest name resolves nothing'
);

select * from finish();
rollback;
