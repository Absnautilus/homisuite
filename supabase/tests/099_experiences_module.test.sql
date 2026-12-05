-- 20261207120000_experiences_module (Fase 4 -- Homisuite Roadmap,
-- "Experiences & Specials"): the Experiences half. A bookable activity
-- (tour, cooking class, spa treatment...) with a participant cap per
-- date+time slot, run either in-house or by an external partner
-- (service_partners.kind = 'experience_operator', reusing the Partner Core
-- generalized in Fase 3 rather than inventing a parallel concept).
--
-- Covers: the public catalog (anon/guest read, admin-only write), the
-- atomic confirm_experience_reservation RPC (capacity enforcement, the
-- already-decided guard, staff vs. linked-partner access), and the
-- zero-grant-vs-RLS distinction on experience_reservation_requests (anon
-- has no table grant at all, so it fails before RLS ever runs).
begin;
create extension if not exists pgtap;
select plan(14);

insert into hotels (id, name, timezone, active) values
  ('00000099-0000-0000-0000-00000000ff01', 'Experiences Test Hotel', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into property_modules (property_id, module_id, enabled)
select m.platform_property_id, mo.id, true
from legacy_property_mapping m, modules mo
where m.legacy_hotel_id = '00000099-0000-0000-0000-00000000ff01' and mo.slug = 'experiences';

insert into auth.users (id) values
  ('00000099-0000-0000-0000-000000000a01'), -- property_admin: experiences.view + experiences.manage
  ('00000099-0000-0000-0000-000000000a02'), -- receptionist: experiences.view only
  ('00000099-0000-0000-0000-000000000a03'), -- no access anywhere
  ('00000099-0000-0000-0000-000000000a04'), -- rep for the linked partner (bb01)
  ('00000099-0000-0000-0000-000000000a05'); -- rep for an unrelated partner (bb02)
insert into profiles (id, full_name) values
  ('00000099-0000-0000-0000-000000000a01', 'Admin 099'),
  ('00000099-0000-0000-0000-000000000a02', 'Reception 099'),
  ('00000099-0000-0000-0000-000000000a03', 'No Access 099'),
  ('00000099-0000-0000-0000-000000000a04', 'Partner Rep 099'),
  ('00000099-0000-0000-0000-000000000a05', 'Other Partner Rep 099');
insert into memberships (profile_id, property_id, role_id, status)
select '00000099-0000-0000-0000-000000000a01', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000099-0000-0000-0000-00000000ff01' and r.slug = 'property_admin';
insert into memberships (profile_id, property_id, role_id, status)
select '00000099-0000-0000-0000-000000000a02', m.platform_property_id, r.id, 'active'
from legacy_property_mapping m, roles r
where m.legacy_hotel_id = '00000099-0000-0000-0000-00000000ff01' and r.slug = 'receptionist';

insert into service_partners (id, kind, name) values
  ('00000099-0000-0000-0000-00000000bb01', 'experience_operator', 'Tour Operator A'),
  ('00000099-0000-0000-0000-00000000bb02', 'experience_operator', 'Other Operator');
insert into service_partner_users (id, auth_user_id, service_partner_id, full_name, active) values
  ('00000099-0000-0000-0000-0000000f0001', '00000099-0000-0000-0000-000000000a04', '00000099-0000-0000-0000-00000000bb01', 'Partner Rep', true),
  ('00000099-0000-0000-0000-0000000f0002', '00000099-0000-0000-0000-000000000a05', '00000099-0000-0000-0000-00000000bb02', 'Other Rep', true);

insert into experience_categories (id, hotel_id, name) values
  ('00000099-0000-0000-0000-00000000cc01', '00000099-0000-0000-0000-00000000ff01', 'Tours');
insert into experiences (id, hotel_id, category_id, name, max_participants) values
  ('00000099-0000-0000-0000-0000000ea001', '00000099-0000-0000-0000-00000000ff01', '00000099-0000-0000-0000-00000000cc01', 'City Walk (in-house)', 4);
insert into experiences (id, hotel_id, category_id, partner_id, name, max_participants) values
  ('00000099-0000-0000-0000-0000000ea002', '00000099-0000-0000-0000-00000000ff01', '00000099-0000-0000-0000-00000000cc01', '00000099-0000-0000-0000-00000000bb01', 'Wine Tasting (partner)', 2);

insert into experience_reservation_requests (id, hotel_id, experience_id, guest_name, party_size, reservation_date, reservation_time) values
  ('00000099-0000-0000-0000-0000000eb001', '00000099-0000-0000-0000-00000000ff01', '00000099-0000-0000-0000-0000000ea001', 'Guest One', 3, '2026-12-20', '10:00'),
  ('00000099-0000-0000-0000-0000000eb002', '00000099-0000-0000-0000-00000000ff01', '00000099-0000-0000-0000-0000000ea001', 'Guest Two', 2, '2026-12-20', '10:00'),
  ('00000099-0000-0000-0000-0000000eb003', '00000099-0000-0000-0000-00000000ff01', '00000099-0000-0000-0000-0000000ea002', 'Guest Three', 2, '2026-12-21', '18:00'),
  ('00000099-0000-0000-0000-0000000eb004', '00000099-0000-0000-0000-00000000ff01', '00000099-0000-0000-0000-0000000ea002', 'Guest Four', 1, '2026-12-21', '18:00');

set local role anon;
select is(
  (select count(*)::int from experiences where id = '00000099-0000-0000-0000-0000000ea001'),
  1,
  'anon reads the public experiences catalog once the module is enabled'
);
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '00000099-0000-0000-0000-000000000a01';

select lives_ok(
  $$insert into experiences (hotel_id, category_id, name, max_participants) values ('00000099-0000-0000-0000-00000000ff01', '00000099-0000-0000-0000-00000000cc01', 'Cooking Class', 6)$$,
  'property_admin (manage) can add an experience to the catalog'
);

set local request.jwt.claim.sub = '00000099-0000-0000-0000-000000000a02';

select throws_ok(
  $$insert into experience_categories (hotel_id, name) values ('00000099-0000-0000-0000-00000000ff01', 'Denied')$$,
  '42501', null,
  'receptionist (view only) cannot write the catalog'
);

select lives_ok(
  $$update experience_reservation_requests set staff_notes = 'ok' where id = '00000099-0000-0000-0000-0000000eb001'$$,
  'receptionist (view) can act on reservation requests'
);

select lives_ok(
  $$select confirm_experience_reservation('00000099-0000-0000-0000-0000000eb001', 'confirmed', null)$$,
  'receptionist confirms a booking within capacity (3 of 4)'
);
select throws_ok(
  $$select confirm_experience_reservation('00000099-0000-0000-0000-0000000eb002', 'confirmed', null)$$,
  '23514', null,
  'confirming a second booking that would exceed max_participants (3+2>4) is rejected'
);
select throws_ok(
  $$select confirm_experience_reservation('00000099-0000-0000-0000-0000000eb001', 'declined', null)$$,
  '22023', null,
  'a decided booking cannot be decided again'
);

set local request.jwt.claim.sub = '00000099-0000-0000-0000-000000000a03';
select throws_ok(
  $$select confirm_experience_reservation('00000099-0000-0000-0000-0000000eb003', 'confirmed', null)$$,
  '42501', null,
  'staff with no experiences permission and no partner link cannot confirm'
);
select is(
  (select count(*)::int from experience_reservation_requests),
  0,
  'staff with no experiences.view sees no reservation requests at all'
);

set local request.jwt.claim.sub = '00000099-0000-0000-0000-000000000a05';
select throws_ok(
  $$select confirm_experience_reservation('00000099-0000-0000-0000-0000000eb003', 'confirmed', null)$$,
  '42501', null,
  'an unrelated partner cannot confirm a booking for a different partner''s experience'
);

set local request.jwt.claim.sub = '00000099-0000-0000-0000-000000000a04';
select lives_ok(
  $$select confirm_experience_reservation('00000099-0000-0000-0000-0000000eb003', 'confirmed', null)$$,
  'the linked partner confirms its own booking within capacity (2 of 2)'
);
select throws_ok(
  $$select confirm_experience_reservation('00000099-0000-0000-0000-0000000eb004', 'confirmed', null)$$,
  '23514', null,
  'the linked partner is also subject to the capacity check (2+1>2)'
);
select is(
  (select name from experiences where id = '00000099-0000-0000-0000-0000000ea002'),
  'Wine Tasting (partner)',
  'the partner can read its own listing''s name to label the booking'
);

set local role anon;
select throws_ok(
  $$select count(*)::int from experience_reservation_requests$$,
  '42501', null,
  'anon has zero grant on reservation requests -- rejected before RLS'
);
reset role;

select * from finish();
rollback;
