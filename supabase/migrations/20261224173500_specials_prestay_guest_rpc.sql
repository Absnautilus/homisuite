-- Specials' own prestay intake RPC -- same shape as Dining/Experiences'
-- sibling migrations, but reuses requested_date/requested_time
-- (specials_orders_schedule_and_booking) instead of
-- reservation_date/reservation_time: a special order has no fixed
-- reservation slot, in-stay or otherwise, so a prestay order only ever
-- carries an optional preferred date/time rather than a required one.
begin;

create function create_special_order_request_prestay(
  p_hotel_slug text,
  p_special_id uuid,
  p_guest_name text,
  p_guest_email text,
  p_guest_phone text,
  p_quantity int default null,
  p_note text default null,
  p_room_number text default null,
  p_booking_reference text default null,
  p_requested_date date default null,
  p_requested_time time default null
) returns special_orders
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hotel_id uuid;
  v_special_hotel_id uuid;
  v_allows_quantity boolean;
  v_order special_orders%rowtype;
begin
  select id into v_hotel_id from hotels where guest_slug = p_hotel_slug and active;
  if v_hotel_id is null then
    raise exception 'hotel_not_found' using errcode = '22023';
  end if;

  if not hotel_has_module(v_hotel_id, 'specials') then
    raise exception 'specials_not_enabled' using errcode = '42501';
  end if;

  select s.hotel_id, s.allows_quantity into v_special_hotel_id, v_allows_quantity
    from specials s
    join special_categories sc on sc.id = s.category_id
    where s.id = p_special_id and s.hotel_id = v_hotel_id and s.active and sc.active;

  if v_special_hotel_id is null then
    raise exception 'special_not_found' using errcode = '22023';
  end if;

  if coalesce(trim(p_guest_name), '') = '' then
    raise exception 'guest_name_required' using errcode = '22023';
  end if;
  if coalesce(trim(p_guest_email), '') = '' or coalesce(trim(p_guest_phone), '') = '' then
    raise exception 'guest_contact_required' using errcode = '22023';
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

  insert into special_orders (
    hotel_id, special_id, room_number, booking_number, guest_name, guest_email, guest_phone,
    quantity, note, source, requested_date, requested_time
  ) values (
    v_hotel_id, p_special_id, p_room_number, p_booking_reference, trim(p_guest_name), trim(p_guest_email), trim(p_guest_phone),
    p_quantity, p_note, 'guest', p_requested_date, p_requested_time
  )
  returning * into v_order;

  return v_order;
end;
$$;

revoke all on function create_special_order_request_prestay(text, uuid, text, text, text, int, text, text, text, date, time) from public;
grant execute on function create_special_order_request_prestay(text, uuid, text, text, text, int, text, text, text, date, time) to anon;

create function get_special_order_tracking(p_order_id uuid) returns table(
  status text,
  guest_name text,
  quantity int,
  special_name text,
  hotel_name text,
  requested_date date,
  requested_time time
)
language sql stable security definer set search_path = public as $$
  select
    o.status, o.guest_name, o.quantity, s.name, h.name, o.requested_date, o.requested_time
  from special_orders o
  join hotels h on h.id = o.hotel_id
  left join specials s on s.id = o.special_id
  where o.id = p_order_id;
$$;

revoke all on function get_special_order_tracking(uuid) from public;
grant execute on function get_special_order_tracking(uuid) to anon, authenticated;

commit;
