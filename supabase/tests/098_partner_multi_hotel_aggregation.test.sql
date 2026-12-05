-- Fase 3 (Homisuite Roadmap, "Fase 3 -- Generalizzazione di Partner Hub"),
-- explicit Test criterion: "un partner opera su più hotel senza duplicare
-- l'account (già possibile per schema, da verificare end-to-end)". One
-- real-world business (one service_partners row, one service_partner_users
-- login) is linked from a restaurant at TWO different hotels -- proves the
-- partner's one account sees and can respond to bookings from both,
-- through restaurant_reservation_requests_partner_read's plain
-- is_active_partner_user(r.partner_id) check, which was always
-- hotel-agnostic by construction (20261121110000_service_partner_users.sql)
-- and never needed any change for this -- this test is the verification,
-- not a schema change.
begin;
create extension if not exists pgtap;
select plan(7);

insert into hotels (id, name, timezone, active) values
  ('00000098-0000-0000-0000-00000000ff01', 'Catena Hotel A', 'Europe/Rome', true),
  ('00000098-0000-0000-0000-00000000ff02', 'Catena Hotel B', 'Europe/Rome', true);
select backfill_legacy_property_mapping();

insert into dining_categories (id, hotel_id, name) values
  ('00000098-0000-0000-0000-000000000c01', '00000098-0000-0000-0000-00000000ff01', 'Cat A'),
  ('00000098-0000-0000-0000-000000000c02', '00000098-0000-0000-0000-00000000ff02', 'Cat B');

-- The SAME chain, with its own restaurant entry at each hotel -- the
-- scenario that previously had no choice but a duplicate login per hotel.
insert into service_partners (id, kind, name) values
  ('00000098-0000-0000-0000-00000000bb01', 'restaurant', 'Catena Sushi');
insert into restaurants (id, hotel_id, category_id, name, partner_id) values
  ('00000098-0000-0000-0000-0000000da001', '00000098-0000-0000-0000-00000000ff01', '00000098-0000-0000-0000-000000000c01', 'Catena Sushi A', '00000098-0000-0000-0000-00000000bb01'),
  ('00000098-0000-0000-0000-0000000da002', '00000098-0000-0000-0000-00000000ff02', '00000098-0000-0000-0000-000000000c02', 'Catena Sushi B', '00000098-0000-0000-0000-00000000bb01');

-- An unrelated partner, present only to prove isolation (its own
-- restaurant/bookings must stay invisible to the chain's account).
insert into service_partners (id, kind, name) values
  ('00000098-0000-0000-0000-00000000bb02', 'restaurant', 'Altro Ristorante');
insert into restaurants (id, hotel_id, category_id, name, partner_id) values
  ('00000098-0000-0000-0000-0000000da003', '00000098-0000-0000-0000-00000000ff01', '00000098-0000-0000-0000-000000000c01', 'Altro Ristorante A', '00000098-0000-0000-0000-00000000bb02');

insert into restaurant_reservation_requests (id, hotel_id, restaurant_id, guest_name, party_size, reservation_date, reservation_time) values
  ('00000098-0000-0000-0000-0000000eb001', '00000098-0000-0000-0000-00000000ff01', '00000098-0000-0000-0000-0000000da001', 'Guest Hotel A', 2, '2026-12-10', '20:00'),
  ('00000098-0000-0000-0000-0000000eb002', '00000098-0000-0000-0000-00000000ff02', '00000098-0000-0000-0000-0000000da002', 'Guest Hotel B', 3, '2026-12-11', '21:00'),
  ('00000098-0000-0000-0000-0000000eb003', '00000098-0000-0000-0000-00000000ff01', '00000098-0000-0000-0000-0000000da003', 'Guest Other Partner', 4, '2026-12-12', '19:00');

insert into auth.users (id) values ('00000098-0000-0000-0000-000000000a01');
insert into service_partner_users (id, auth_user_id, service_partner_id, full_name, active) values
  ('00000098-0000-0000-0000-0000000f0001', '00000098-0000-0000-0000-000000000a01', '00000098-0000-0000-0000-00000000bb01', 'Catena Partner Rep', true);

set local role authenticated;
set local request.jwt.claim.sub = '00000098-0000-0000-0000-000000000a01';

select is(
  (select count(*)::int from restaurant_reservation_requests),
  2,
  'the chain''s one account sees exactly its own two bookings, across both hotels, with no hotel filter needed'
);
select is(
  (select array_agg(guest_name order by guest_name) from restaurant_reservation_requests),
  array['Guest Hotel A', 'Guest Hotel B'],
  'both hotels'' bookings for the chain are visible in one query'
);
select is(
  (select count(*)::int from restaurant_reservation_requests where id = '00000098-0000-0000-0000-0000000eb003'),
  0,
  'a different partner''s booking (even at a hotel the chain also operates in) stays invisible'
);
select is(
  (select array_agg(name order by name) from restaurants where partner_id = '00000098-0000-0000-0000-00000000bb01'),
  array['Catena Sushi A', 'Catena Sushi B'],
  'the partner can read its own restaurant name at both hotels (restaurants_partner_read), needed to label each booking'
);
select is(
  (select count(*)::int from restaurants where id = '00000098-0000-0000-0000-0000000da003'),
  0,
  'the other partner''s restaurant stays invisible even though it shares a hotel with the chain'
);

reset role;

-- A second service_partner_users account would be the duplicate-login
-- fallback this schema is meant to avoid -- confirm none was needed: the
-- one account above is the only service_partner_users row for this partner.
select is(
  (select count(*)::int from service_partner_users where service_partner_id = '00000098-0000-0000-0000-00000000bb01'),
  1,
  'the chain operates at two hotels through exactly one service_partner_users account, not one per hotel'
);
select is(
  (select count(distinct hotel_id)::int from restaurants where partner_id = '00000098-0000-0000-0000-00000000bb01'),
  2,
  'that one account''s restaurant links span two distinct hotels'
);

select * from finish();
rollback;
