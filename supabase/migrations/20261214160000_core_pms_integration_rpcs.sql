-- Hotel Core PMS ownership, step 1 (backend): property-scoped PMS/OHIP
-- configuration RPCs authorized by Core, not by Housekeeping.
--
-- Plan: docs/architecture/hotel-core-pms-ownership.md. Until now the only
-- way to read or write pms_integrations was get_pms_integration_status() /
-- save_pms_integration(), which take a legacy hotels.id, require an active
-- Housekeeping staff_profiles row (current_staff_active()) and check the
-- module permission guest_requests.pms.manage. That couples PMS setup to
-- Housekeeping: a property that does not use Housekeeping cannot configure
-- its PMS at all.
--
-- These two functions take the Core property id, authorize on the Core
-- permission core.property.manage (granted to property_admin and
-- organization_admin, the same roles that hold guest_requests.pms.manage
-- today), and need no Housekeeping profile or entitlement. Storage is
-- unchanged: pms_integrations stays keyed by the legacy hotel id, resolved
-- through legacy_property_mapping, so sync-pms-stays keeps working as is.
--
-- The legacy RPCs are left untouched; the Housekeeping PMS tab keeps
-- working until the Core settings page replaces it (step 2).
--
-- Additions over the legacy save:
--   * the OHIP gateway URL must be https on an oraclecloud.com host, so a
--     saved configuration cannot point the server-side sync at an
--     arbitrary outbound address;
--   * every save writes an audit_logs row (never the credentials
--     themselves, only whether they changed).

create or replace function public.core_get_pms_integration_status(p_property_id uuid)
returns table (
  property_id uuid,
  mode public.stay_source,
  ohip_hotel_code text,
  ohip_enterprise_id text,
  ohip_gateway_url text,
  has_credentials boolean,
  last_sync_at timestamptz,
  last_sync_status text,
  last_sync_error text
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_hotel_id uuid;
begin
  if auth.uid() is null
     or p_property_id is null
     or not public.profile_has_permission(auth.uid(), p_property_id, 'core.property.manage') then
    raise exception 'not authorized';
  end if;

  select lm.legacy_hotel_id into v_hotel_id
  from public.legacy_property_mapping lm
  where lm.platform_property_id = p_property_id
  limit 1;

  if v_hotel_id is null then
    raise exception 'property not linked';
  end if;

  -- Every column reference is alias-qualified: the OUT columns above are
  -- also plpgsql variables (see 20260827122300 for the ambiguity this
  -- caused in the legacy function).
  return query
    select p_property_id, pi.mode, pi.ohip_hotel_code, pi.ohip_enterprise_id, pi.ohip_gateway_url,
      (pi.ohip_client_id is not null and pi.ohip_client_secret is not null),
      pi.last_sync_at, pi.last_sync_status, pi.last_sync_error
    from public.pms_integrations pi
    where pi.hotel_id = v_hotel_id
    union all
    select p_property_id, 'manual'::public.stay_source, null::text, null::text, null::text,
      false, null::timestamptz, null::text, null::text
    where not exists (select 1 from public.pms_integrations x where x.hotel_id = v_hotel_id);
end;
$$;

create or replace function public.core_save_pms_integration(
  p_property_id uuid,
  p_mode public.stay_source,
  p_ohip_hotel_code text,
  p_ohip_enterprise_id text,
  p_ohip_gateway_url text,
  p_ohip_client_id text,
  p_ohip_client_secret text,
  p_ohip_app_key text
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_hotel_id uuid;
  v_gateway text := nullif(btrim(p_ohip_gateway_url), '');
  v_old jsonb;
begin
  if auth.uid() is null
     or p_property_id is null
     or not public.profile_has_permission(auth.uid(), p_property_id, 'core.property.manage') then
    raise exception 'not authorized';
  end if;

  if p_mode is null then
    raise exception 'mode required';
  end if;

  if v_gateway is not null
     and v_gateway !~* '^https://([a-z0-9-]+\.)+oraclecloud\.com(:[0-9]+)?(/[^[:space:]]*)?$' then
    raise exception 'invalid gateway url';
  end if;

  select lm.legacy_hotel_id into v_hotel_id
  from public.legacy_property_mapping lm
  where lm.platform_property_id = p_property_id
  limit 1;

  if v_hotel_id is null then
    raise exception 'property not linked';
  end if;

  select jsonb_build_object(
      'mode', pi.mode,
      'ohip_hotel_code', pi.ohip_hotel_code,
      'ohip_enterprise_id', pi.ohip_enterprise_id,
      'ohip_gateway_url', pi.ohip_gateway_url)
    into v_old
  from public.pms_integrations pi
  where pi.hotel_id = v_hotel_id;

  insert into public.pms_integrations (
    hotel_id, mode, ohip_hotel_code, ohip_enterprise_id, ohip_gateway_url,
    ohip_client_id, ohip_client_secret, ohip_app_key
  )
  values (
    v_hotel_id, p_mode, p_ohip_hotel_code, p_ohip_enterprise_id, v_gateway,
    p_ohip_client_id, p_ohip_client_secret, p_ohip_app_key
  )
  on conflict (hotel_id) do update set
    mode = excluded.mode,
    ohip_hotel_code = excluded.ohip_hotel_code,
    ohip_enterprise_id = excluded.ohip_enterprise_id,
    ohip_gateway_url = excluded.ohip_gateway_url,
    -- A null credential means "keep the stored one": the UI never receives
    -- secrets back, so it can only send new values or nothing.
    ohip_client_id = coalesce(excluded.ohip_client_id, public.pms_integrations.ohip_client_id),
    ohip_client_secret = coalesce(excluded.ohip_client_secret, public.pms_integrations.ohip_client_secret),
    ohip_app_key = coalesce(excluded.ohip_app_key, public.pms_integrations.ohip_app_key);

  insert into public.audit_logs (actor_profile_id, property_id, action, target_type, target_id, old_value, new_value)
  values (
    auth.uid(), p_property_id, 'core.pms_integration.save', 'pms_integration', v_hotel_id,
    v_old,
    jsonb_build_object(
      'mode', p_mode,
      'ohip_hotel_code', p_ohip_hotel_code,
      'ohip_enterprise_id', p_ohip_enterprise_id,
      'ohip_gateway_url', v_gateway,
      'credentials_changed', (p_ohip_client_id is not null or p_ohip_client_secret is not null or p_ohip_app_key is not null))
  );
end;
$$;

revoke all on function public.core_get_pms_integration_status(uuid) from public, anon;
revoke all on function public.core_save_pms_integration(uuid, public.stay_source, text, text, text, text, text, text) from public, anon;
grant execute on function public.core_get_pms_integration_status(uuid) to authenticated;
grant execute on function public.core_save_pms_integration(uuid, public.stay_source, text, text, text, text, text, text) to authenticated;
