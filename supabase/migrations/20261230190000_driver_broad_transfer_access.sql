-- A driver login still sees only their own assigned transfers by default.
-- A manager can grant one specific driver an extra "vede tutte le corse"
-- permission (not automatic for every driver), which also then lets them
-- read the full driver roster (to show colleagues' names on those rows).
-- Every dispatcher RPC (partner_respond_to_transfer, partner_assign_driver,
-- partner_dispatch, partner_update_trip_status, partner_set_transfer_payment)
-- is untouched: this only widens what a driver can SELECT, never what they
-- can act on.
alter table partner_capabilities
  add column can_view_all_transfers boolean not null default false;

-- Reused both by the RLS policies below and directly from the frontend (to
-- decide whether to show the "Tutte le corse" tab at all).
create or replace function partner_driver_can_view_all(p_partner uuid)
returns boolean
language sql stable security definer set search_path = 'public', 'pg_temp'
as $$
  select coalesce((
    select c.can_view_all_transfers
    from service_partner_users u
    join partner_capabilities c on c.member_id = u.id and c.partner_id = u.service_partner_id and c.account_id = u.auth_user_id
    where u.auth_user_id = auth.uid() and u.active and u.service_partner_id = p_partner and c.capability = 'driver'
  ), false);
$$;

grant execute on function partner_driver_can_view_all(uuid) to authenticated;

-- Tells the frontend which transfer_drivers row is "me", so "Assegnate a
-- me" can be told apart from "Tutte le corse" once the latter unlocks
-- everyone else's rows too.
create or replace function partner_my_driver_id()
returns uuid
language sql stable security definer set search_path = 'public', 'pg_temp'
as $$
  select td.id from transfer_drivers td
  join service_partner_users spu on spu.id = td.service_partner_user_id
  where spu.auth_user_id = auth.uid() and spu.active
  limit 1
$$;

grant execute on function partner_my_driver_id() to authenticated;

drop policy transfers_partner_read on transfers;
create policy transfers_partner_read on transfers
  for select to authenticated
  using (
    taxi_company_id is not null and (
      (is_active_partner_user(taxi_company_id) and coalesce(partner_capability(taxi_company_id), 'operator') <> 'driver')
      or (
        coalesce(partner_capability(taxi_company_id), 'operator') = 'driver'
        and (
          (driver_id is not null and partner_is_my_assigned_driver(driver_id))
          or partner_driver_can_view_all(taxi_company_id)
        )
      )
    )
  );

drop policy transfer_drivers_driver_read on transfer_drivers;
create policy transfer_drivers_driver_read on transfer_drivers
  for select to authenticated
  using (
    exists (
      select 1 from service_partner_users spu
      where spu.id = transfer_drivers.service_partner_user_id and spu.auth_user_id = auth.uid() and spu.active
    )
    or partner_driver_can_view_all(service_partner_id)
  );

-- Manager-only toggle for one driver's extra permission (mirrors
-- partner_set_capability's own manager-check shape).
create or replace function partner_set_driver_broad_access(p_member uuid, p_enabled boolean)
returns void
language plpgsql security definer set search_path = 'public', 'pg_temp'
as $$
declare u service_partner_users%rowtype;
begin
  select * into u from service_partner_users where id = p_member and auth_user_id <> auth.uid()
    and partner_capability(service_partner_id) = 'manager' for update;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce((select capability from partner_capabilities where member_id = p_member), 'operator') <> 'driver' then
    raise exception 'not_a_driver' using errcode = '22023';
  end if;
  update partner_capabilities set can_view_all_transfers = p_enabled where member_id = p_member;
end;
$$;

grant execute on function partner_set_driver_broad_access(uuid, boolean) to authenticated;

drop function if exists partner_team();
create function partner_team()
returns table(member uuid, display_name text, capability text, active boolean, me boolean, driver_id uuid, can_view_all_transfers boolean)
language sql stable security definer set search_path = 'public', 'pg_temp'
as $$
  select u.id, u.full_name, coalesce(c.capability,'operator'), u.active, u.auth_user_id=auth.uid(), td.id, coalesce(c.can_view_all_transfers, false)
  from service_partner_users u
  left join partner_capabilities c on c.member_id=u.id and c.partner_id=u.service_partner_id and c.account_id=u.auth_user_id
  left join transfer_drivers td on td.service_partner_user_id = u.id
  where partner_capability(u.service_partner_id)='manager'
  order by u.full_name
$$;

grant execute on function partner_team() to authenticated;
