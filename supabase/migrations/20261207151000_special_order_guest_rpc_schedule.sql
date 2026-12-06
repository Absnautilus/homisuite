-- Follow-up to 20261207150000's new special_orders.requested_date/time:
-- extend the guest-facing create RPC with the same two optional params,
-- validated the same way Dining's/Experiences' own guest RPCs validate
-- reservation_date (must not be in the past) -- except both stay fully
-- optional here (unlike those modules' NOT NULL reservation_date/time),
-- since null still means "as soon as possible" for a guest order too.
begin;

-- Adding parameters changes the function's identity (name + arg types), so
-- a plain create-or-replace would leave the old 4-arg overload in place
-- alongside this one -- drop it explicitly instead of accumulating overloads.
drop function if exists create_special_order_request(text, uuid, int, text);

create function create_special_order_request(
  p_token text,
  p_special_id uuid,
  p_quantity int default null,
  p_note text default null,
  p_requested_date date default null,
  p_requested_time time default null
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

  if p_requested_date is not null and p_requested_date < current_date then
    raise exception 'invalid_requested_date' using errcode = '22023';
  end if;

  update guest_requests_guest_sessions set last_seen_at = now()
    where token_hash = encode(digest(p_token, 'sha256'), 'hex');

  select r.room_number into v_room_number from rooms r where r.id = v_stay.room_id;

  insert into special_orders (
    hotel_id, special_id, stay_id, room_number, guest_name, quantity, note, source,
    requested_date, requested_time
  ) values (
    v_stay.hotel_id, p_special_id, v_stay.id, v_room_number, v_stay.guest_last_name, p_quantity, p_note, 'guest',
    p_requested_date, p_requested_time
  )
  returning * into v_order;

  return v_order;
end;
$$;

revoke all on function create_special_order_request(text, uuid, int, text, date, time) from public;
grant execute on function create_special_order_request(text, uuid, int, text, date, time) to anon;

commit;
