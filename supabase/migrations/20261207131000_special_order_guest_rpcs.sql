-- Specials' guest-facing RPC surface -- same three-function shape as
-- Experiences' own guest RPCs (create/list/cancel), reusing
-- guest_stay_from_token() identity, but simpler: a special order has no
-- reservation_date/reservation_time at all (it's an immediate
-- room-service-style request, not a scheduled booking), so there is no
-- date/checkout-bound validation to carry over, and no idempotency guard
-- either -- Dining/Experiences' idempotency relies on a natural
-- stay+item+date+time dedup key a double-tap would collide on; Specials
-- has no such key (a guest legitimately placing two separate orders for
-- the same item back to back is not a duplicate), so this is left to the
-- guest UI (disable the button after submit) rather than forcing an
-- ill-fitting dedup rule onto a feature that doesn't have the key for it.
begin;

create function create_special_order_request(
  p_token text,
  p_special_id uuid,
  p_quantity int default null,
  p_note text default null
) returns special_orders
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_stay stays%rowtype;
  v_room_number text;
  v_special_hotel_id uuid;
  v_allows_quantity boolean;
  v_order special_orders%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  if not hotel_has_module(v_stay.hotel_id, 'specials') then
    raise exception 'specials_not_enabled' using errcode = '42501';
  end if;

  select s.hotel_id, s.allows_quantity into v_special_hotel_id, v_allows_quantity
    from specials s
    join special_categories sc on sc.id = s.category_id
    where s.id = p_special_id and s.hotel_id = v_stay.hotel_id and s.active and sc.active;

  if v_special_hotel_id is null then
    raise exception 'special_not_found' using errcode = '22023';
  end if;

  if p_quantity is not null and (p_quantity < 1 or p_quantity > 50) then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_quantity is not null and not v_allows_quantity then
    raise exception 'quantity_not_allowed' using errcode = '22023';
  end if;

  if p_note is not null and char_length(p_note) > 500 then
    raise exception 'note_too_long' using errcode = '22023';
  end if;

  update guest_requests_guest_sessions set last_seen_at = now()
    where token_hash = encode(digest(p_token, 'sha256'), 'hex');

  select r.room_number into v_room_number from rooms r where r.id = v_stay.room_id;

  insert into special_orders (
    hotel_id, special_id, stay_id, room_number, guest_name, quantity, note, source
  ) values (
    v_stay.hotel_id, p_special_id, v_stay.id, v_room_number, v_stay.guest_last_name, p_quantity, p_note, 'guest'
  )
  returning * into v_order;

  return v_order;
end;
$$;

revoke all on function create_special_order_request(text, uuid, int, text) from public;
grant execute on function create_special_order_request(text, uuid, int, text) to anon;

create function list_my_special_orders(p_token text) returns setof special_orders
language plpgsql security definer stable set search_path = public as $$
declare
  v_stay stays%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  return query
    select o.*
    from special_orders o
    where o.stay_id = v_stay.id
    order by o.created_at desc;
end;
$$;

revoke all on function list_my_special_orders(text) from public;
grant execute on function list_my_special_orders(text) to anon;

create function cancel_special_order(
  p_token text,
  p_order_id uuid
) returns special_orders
language plpgsql security definer set search_path = public as $$
declare
  v_stay stays%rowtype;
  v_order special_orders%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  update special_orders
    set status = 'cancelled'
    where id = p_order_id
      and stay_id = v_stay.id
      and status not in ('completed', 'cancelled')
    returning * into v_order;

  if v_order.id is null then
    raise exception 'order_not_cancellable' using errcode = '22023';
  end if;

  return v_order;
end;
$$;

revoke all on function cancel_special_order(text, uuid) from public;
grant execute on function cancel_special_order(text, uuid) to anon;

commit;
