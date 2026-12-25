-- Operator (PIN, staff.homisuite.com) accounts are created via
-- create-staff-account into staff_profiles, but until now Team
-- (apps/web) had no way to see, suspend/reactivate or reset the PIN of
-- one afterward: getTeamMembers only ever reads `memberships`, and an
-- operatore account has none (see create-staff-account's own header for
-- why it's a bare staff_profiles + auth user, with no profiles/
-- memberships row at all). These two RPCs are the read/toggle half of
-- closing that gap -- the PIN reset itself needs the Auth Admin API, so
-- it's a new edge function (reset-operator-staff-pin) instead.
begin;

create function list_operator_staff_profiles(p_property_id uuid) returns table(
  id uuid,
  name text,
  login_username text,
  department text,
  active boolean,
  on_duty boolean,
  last_seen_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_hotel_id uuid;
begin
  v_hotel_id := core_hotel_id_for_property(p_property_id);
  if v_hotel_id is null or not core_staff_manage_allowed(v_hotel_id) then
    return;
  end if;

  return query
    select sp.id, sp.name, sp.login_username, sp.department::text, sp.active, sp.on_duty, sp.last_seen_at
    from staff_profiles sp
    where sp.hotel_id = v_hotel_id and sp.role = 'operatore'
    order by sp.name;
end;
$$;

revoke all on function list_operator_staff_profiles(uuid) from public;
grant execute on function list_operator_staff_profiles(uuid) to authenticated;

create function set_operator_staff_active(p_staff_profile_id uuid, p_active boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_hotel_id uuid;
begin
  select hotel_id into v_hotel_id from staff_profiles where id = p_staff_profile_id and role = 'operatore';
  if v_hotel_id is null or not core_staff_manage_allowed(v_hotel_id) then
    return false;
  end if;

  update staff_profiles set active = p_active where id = p_staff_profile_id;
  return true;
end;
$$;

revoke all on function set_operator_staff_active(uuid, boolean) from public;
grant execute on function set_operator_staff_active(uuid, boolean) to authenticated;

commit;
