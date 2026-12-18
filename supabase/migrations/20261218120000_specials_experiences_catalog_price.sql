-- Specials/Experiences: price moves to the product catalog (specials/
-- experiences), not to be retyped on every order/reservation. unit_price
-- on special_orders/experience_reservation_requests stays (still editable
-- per order for one-off adjustments), but now defaults from the
-- catalog's own price at insert time, via trigger -- covers every insert
-- path (staff form, guest app) uniformly, not just one client call site.
-- Grants are unaffected: specials/experiences already grant whole-table
-- insert/update to authenticated with no column restriction (see
-- 20261207130000_specials_module.sql), so a new column needs none.

begin;

alter table specials add column price numeric(10, 2) check (price is null or price >= 0);
alter table experiences add column price numeric(10, 2) check (price is null or price >= 0);

create function specials_default_order_unit_price() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.unit_price is null then
    select price into new.unit_price from specials where id = new.special_id;
  end if;
  return new;
end;
$$;

revoke all on function specials_default_order_unit_price() from public, anon, authenticated;

create trigger specials_default_order_unit_price
  before insert on special_orders
  for each row execute function specials_default_order_unit_price();

create function experiences_default_reservation_unit_price() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.unit_price is null then
    select price into new.unit_price from experiences where id = new.experience_id;
  end if;
  return new;
end;
$$;

revoke all on function experiences_default_reservation_unit_price() from public, anon, authenticated;

create trigger experiences_default_reservation_unit_price
  before insert on experience_reservation_requests
  for each row execute function experiences_default_reservation_unit_price();

comment on column specials.price is 'Catalog unit price ("listino"). Copied onto special_orders.unit_price at order creation (see specials_default_order_unit_price) if not explicitly set; still editable per order afterwards.';
comment on column experiences.price is 'Catalog unit price ("listino"). Copied onto experience_reservation_requests.unit_price at reservation creation (see experiences_default_reservation_unit_price) if not explicitly set; still editable per reservation afterwards.';

commit;
