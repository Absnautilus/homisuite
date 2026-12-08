-- Fase 5 (Homisuite Roadmap), step 4 follow-up -- hotels has no RLS select
-- policy at all for a plain Core-platform staff member (every existing
-- policy is either the legacy current_staff_hotel()/current_staff_is_master()
-- path, or a platform-admin/partner read) -- so the admin UI's own Settings
-- tab, reading hotels.primary_taxi_company_id via a plain client select,
-- silently returns zero rows for any property with no legacy staff_profiles
-- bridging. Same resolution set_primary_taxi_company (20261207180000)
-- already used for the write side: a narrow, explicitly-permission-checked
-- security definer function instead of a blanket RLS grant that would also
-- expose every other hotels column.
begin;

create function get_primary_taxi_company(p_hotel_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_taxi_company_id uuid;
begin
  if not has_permission(legacy_hotel_property_id(p_hotel_id), 'transfers.view') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select primary_taxi_company_id into v_taxi_company_id from hotels where id = p_hotel_id;

  return v_taxi_company_id;
end;
$$;

revoke all on function get_primary_taxi_company(uuid) from public;
grant execute on function get_primary_taxi_company(uuid) to authenticated;

commit;
