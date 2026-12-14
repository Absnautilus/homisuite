-- Recovered from production (supabase_migrations.schema_migrations, version
-- 20261123161217): this migration was applied to the live project but never
-- committed, so a database built from this repository had no
-- restaurant_reservation_requests.attendance_status and no
-- partner_set_attendance(). apps/partner selects that column, so the
-- partner dashboard query failed with 400 on every fresh database (the
-- partner e2e smoke test). Same version as production, so applying it there
-- is a no-op for the migration history.
begin;

alter table restaurant_reservation_requests
  add column attendance_status text not null default 'pending'
  check (attendance_status in ('pending', 'arrived', 'no_show'));

-- Mirrors partner_respond_to_reservation's own shape: resolve the caller's
-- partner from their own active service_partner_users row rather than
-- trusting a client-supplied partner id, same reason that RPC exists at
-- all instead of a raw grant on this column.
create function partner_set_attendance(
  p_request_id uuid,
  p_attendance text
) returns restaurant_reservation_requests
language plpgsql security definer set search_path = public as $$
declare
  v_partner_id uuid;
  v_status text;
  v_request restaurant_reservation_requests%rowtype;
begin
  if p_attendance not in ('pending', 'arrived', 'no_show') then
    raise exception 'invalid_attendance' using errcode = '22023';
  end if;

  select r.partner_id, rr.confirmation_status into v_partner_id, v_status
    from restaurant_reservation_requests rr
    join restaurants r on r.id = rr.restaurant_id
    where rr.id = p_request_id;

  if v_partner_id is null then
    raise exception 'reservation_not_found_or_not_linked' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_partner_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if v_status != 'confirmed' then
    raise exception 'reservation_not_confirmed' using errcode = '22023';
  end if;

  update restaurant_reservation_requests set
    attendance_status = p_attendance
  where id = p_request_id
  returning * into v_request;

  return v_request;
end;
$$;

revoke all on function partner_set_attendance(uuid, text) from public;
grant execute on function partner_set_attendance(uuid, text) to authenticated;

commit;
