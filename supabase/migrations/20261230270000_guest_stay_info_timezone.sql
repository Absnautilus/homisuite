-- guest_stay_info widened with the property's IANA timezone, so the guest
-- app can compute "open now" for Dining restaurants in the hotel's own
-- time zone (same reasoning apps/web's RestaurantsTab already uses) instead
-- of the guest's own device time zone. Carries forward every column
-- 20261227140000 (the latest prior widening) defined -- same drop+recreate
-- every prior widening of this function used, since a function's return
-- type can't change via CREATE OR REPLACE.

begin;

drop function guest_stay_info(text, date);

create function guest_stay_info(p_token text, p_task_date date default current_date) returns table(
  room_number text,
  guest_last_name text,
  check_out_at timestamptz,
  hotel_name text,
  hotel_phone text,
  hotel_address text,
  hotel_email text,
  hotel_check_out_time text,
  hotel_wifi_network text,
  hotel_wifi_password text,
  hotel_breakfast_hours text,
  hotel_bar_hours text,
  hotel_brand_color text,
  hotel_logo_path text,
  hotel_logo_updated_at text,
  hotel_website text,
  do_not_disturb boolean,
  hotel_timezone text
)
language sql security definer stable set search_path = public, extensions as $$
  select
    r.room_number,
    s.guest_last_name,
    s.check_out_at,
    h.name,
    p.settings ->> 'phone',
    p.settings ->> 'address',
    p.settings ->> 'publicEmail',
    p.settings ->> 'checkOutTime',
    p.settings ->> 'wifiNetwork',
    p.settings ->> 'wifiPassword',
    p.settings ->> 'breakfastHours',
    p.settings ->> 'barHours',
    p.settings ->> 'brandColor',
    case when p.id is not null then p.id::text || '/logo.png' else null end,
    p.settings ->> 'logoUpdatedAt',
    p.settings ->> 'website',
    coalesce(t.do_not_disturb, false),
    coalesce(p.timezone, 'UTC')
  from guest_requests_guest_sessions gs
  join stays s on s.id = gs.stay_id
  join rooms r on r.id = s.room_id
  join hotels h on h.id = s.hotel_id
  left join legacy_property_mapping m on m.legacy_hotel_id = h.id
  left join properties p on p.id = m.platform_property_id
  left join housekeeping_room_tasks t
    on t.property_id = p.id and t.room_number = r.room_number and t.task_date = p_task_date
  where gs.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and gs.revoked_at is null
    and gs.expires_at > now()
    and s.status = 'active'
    and now() < s.check_out_at
  limit 1;
$$;

revoke all on function guest_stay_info(text, date) from public;
grant execute on function guest_stay_info(text, date) to anon;

commit;
