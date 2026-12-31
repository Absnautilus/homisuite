-- Real driver GPS tracking for the "Autisti disponibili" panel added in
-- the previous migration's own session: a driver-login's browser reports
-- its own position (self-service, same is_active_partner_user shape as
-- partner_my_driver_id) while they have an active trip; the dispatch
-- view shows it on a real OpenStreetMap/Leaflet map. Only ever written by
-- the driver's own authenticated session -- never set by a manager or by
-- the external/manual roster rows that have no login at all.
begin;

alter table transfer_drivers
  add column last_lat numeric,
  add column last_lng numeric,
  add column last_location_at timestamptz;

create function partner_report_driver_location(p_lat numeric, p_lng numeric)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_driver_id uuid;
begin
  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'invalid_coordinates' using errcode = '22023';
  end if;

  select td.id into v_driver_id
  from transfer_drivers td
  join service_partner_users spu on spu.id = td.service_partner_user_id
  where spu.auth_user_id = auth.uid() and spu.active;

  if v_driver_id is null then
    raise exception 'not_a_driver' using errcode = '42501';
  end if;

  update transfer_drivers set last_lat = p_lat, last_lng = p_lng, last_location_at = now() where id = v_driver_id;
end;
$$;

revoke all on function partner_report_driver_location(numeric, numeric) from public, anon;
grant execute on function partner_report_driver_location(numeric, numeric) to authenticated;

commit;
