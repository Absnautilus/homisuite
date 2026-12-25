-- Dining/Experiences/Specials' own prestay intake RPCs (see the three
-- migrations that follow) need somewhere to reach a guest who has no stay
-- yet -- unlike an in-stay request, where staff can always fall back to
-- the guest's room or the Smart Inbox conversation. Transfer already had
-- both columns from its own first migration (transfers_module_step1);
-- this backfills the same two nullable columns onto the other three
-- request tables so their 'guest'-source, stay-free rows have the same
-- reachability.
begin;

alter table restaurant_reservation_requests
  add column guest_email text,
  add column guest_phone text;

alter table experience_reservation_requests
  add column guest_email text,
  add column guest_phone text;

alter table special_orders
  add column guest_email text,
  add column guest_phone text;

commit;
