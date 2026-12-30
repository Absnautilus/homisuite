-- A real "driver" login, not just the existing transfer_drivers roster
-- entry (name/phone/vehicle_info, no account at all). A manager can now
-- link one of their own transfer_drivers rows to a collaborator's login
-- (service_partner_users), giving that account a 'driver' capability --
-- restricted, by RLS below, to only the transfers assigned to them, not
-- the whole company's bookings/commissions/team the existing
-- manager/accounts/operator capabilities can already see.

alter table partner_capabilities
  drop constraint partner_capabilities_capability_check,
  add constraint partner_capabilities_capability_check
    check (capability in ('manager', 'accounts', 'driver'));

-- Nullable + unique: most driver roster rows stay login-less (a company
-- can track a driver without ever giving them app access), and a login
-- links to at most one roster row at a time -- partner_set_capability
-- below always clears the old link before setting a new one.
alter table transfer_drivers
  add column service_partner_user_id uuid references service_partner_users(id) on delete set null,
  add constraint transfer_drivers_service_partner_user_id_key unique (service_partner_user_id);

-- Widened to accept 'driver' (only for a taxi_company partner) and an
-- optional p_driver_id to link/relink which transfer_drivers row this
-- login is. Re-callable with the same capability to just change the
-- link (the old link is always cleared first, so re-assigning a login
-- to a different vehicle/roster row is just calling this again).
create or replace function partner_set_capability(p_member uuid, p_capability text, p_driver_id uuid default null)
returns void
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  u service_partner_users%rowtype;
  v_kind text;
begin
  select * into u from service_partner_users where id=p_member and auth_user_id<>auth.uid()
    and partner_capability(service_partner_id)='manager' for update;
  if not found or p_capability not in ('manager','operator','accounts','driver') or (not u.active and p_capability<>'operator')
  then raise exception 'forbidden' using errcode='42501'; end if;

  if p_capability = 'driver' then
    select kind into v_kind from service_partners where id = u.service_partner_id;
    if v_kind <> 'taxi_company' then
      raise exception 'driver_requires_taxi_company' using errcode = '22023';
    end if;
    if p_driver_id is not null and not exists (
      select 1 from transfer_drivers where id = p_driver_id and service_partner_id = u.service_partner_id
    ) then
      raise exception 'driver_not_found' using errcode = '22023';
    end if;
  end if;

  update transfer_drivers set service_partner_user_id = null where service_partner_user_id = u.id;

  if p_capability='operator' then
    delete from partner_capabilities where member_id=u.id;
  else
    insert into partner_capabilities values(u.id,u.service_partner_id,u.auth_user_id,p_capability)
    on conflict(member_id) do update set capability=excluded.capability,partner_id=excluded.partner_id,account_id=excluded.account_id;
  end if;

  if p_capability = 'driver' and p_driver_id is not null then
    update transfer_drivers set service_partner_user_id = u.id where id = p_driver_id;
  end if;
end $$;

-- Adds the linked transfer_drivers row (if any) so Collaboratori can show
-- and change it per member.
drop function if exists partner_team();
create function partner_team()
returns table(member uuid, display_name text, capability text, active boolean, me boolean, driver_id uuid)
language sql
stable
security definer
set search_path = 'public', 'pg_temp'
as $$
  select u.id, u.full_name, coalesce(c.capability,'operator'), u.active, u.auth_user_id=auth.uid(), td.id
  from service_partner_users u
  left join partner_capabilities c on c.member_id=u.id and c.partner_id=u.service_partner_id and c.account_id=u.auth_user_id
  left join transfer_drivers td on td.service_partner_user_id = u.id
  where partner_capability(u.service_partner_id)='manager'
  order by u.full_name
$$;

grant execute on function partner_set_capability(uuid, text, uuid) to authenticated;
grant execute on function partner_team() to authenticated;

-- RLS: a driver-capability account only ever sees/acts on the transfers
-- (and its own transfer_drivers row) linked to it -- everything else
-- stays gated by is_active_partner_user exactly as before, but now with
-- "and you're not a driver" added, so the two kinds of access never
-- overlap (a driver isn't also an operator-level viewer of every booking).
drop policy transfers_partner_read on transfers;
create policy transfers_partner_read on transfers
  for select to authenticated
  using (
    (taxi_company_id is not null) and (
      (is_active_partner_user(taxi_company_id) and coalesce(partner_capability(taxi_company_id), 'operator') <> 'driver')
      or (
        coalesce(partner_capability(taxi_company_id), 'operator') = 'driver'
        and driver_id in (
          select td.id from transfer_drivers td
          join service_partner_users spu on spu.id = td.service_partner_user_id
          where spu.auth_user_id = auth.uid() and spu.active
        )
      )
    )
  );

drop policy transfer_drivers_manage on transfer_drivers;
create policy transfer_drivers_manage on transfer_drivers
  for all to authenticated
  using (is_active_partner_user(service_partner_id) and coalesce(partner_capability(service_partner_id), 'operator') <> 'driver')
  with check (is_active_partner_user(service_partner_id) and coalesce(partner_capability(service_partner_id), 'operator') <> 'driver');

create policy transfer_drivers_driver_read on transfer_drivers
  for select to authenticated
  using (
    exists (
      select 1 from service_partner_users spu
      where spu.id = transfer_drivers.service_partner_user_id and spu.auth_user_id = auth.uid() and spu.active
    )
  );

-- Dispatcher-only RPCs (accept/decline a booking, (re)assign a driver) now
-- explicitly refuse a driver-capability caller -- RLS alone doesn't guard
-- these since they're SECURITY DEFINER and only ever checked
-- is_active_partner_user, which a driver login still passes.
create or replace function partner_respond_to_transfer(p_transfer_id uuid, p_status text, p_note text default null)
returns transfers
language plpgsql
security definer
set search_path = 'public'
as $$
declare
  v_taxi_company_id uuid;
  v_transfer transfers%rowtype;
begin
  if p_status not in ('confirmed', 'rejected_by_taxi') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  select taxi_company_id into v_taxi_company_id from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_taxi_company_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if partner_capability(v_taxi_company_id) = 'driver' then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update transfers set
    status = p_status,
    taxi_response_note = p_note
  where id = p_transfer_id and status = 'awaiting_taxi'
  returning * into v_transfer;

  if v_transfer.id is null then
    raise exception 'already_decided' using errcode = '22023';
  end if;

  return v_transfer;
end;
$$;

create or replace function partner_assign_driver(p_transfer_id uuid, p_driver_id uuid)
returns transfers
language plpgsql
security definer
set search_path = 'public'
as $$
declare
  v_taxi_company_id uuid;
  v_driver_partner_id uuid;
  v_transfer transfers%rowtype;
begin
  select taxi_company_id into v_taxi_company_id from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_taxi_company_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  if partner_capability(v_taxi_company_id) = 'driver' then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select service_partner_id into v_driver_partner_id from transfer_drivers where id = p_driver_id and active;
  if v_driver_partner_id is null or v_driver_partner_id <> v_taxi_company_id then
    raise exception 'driver_not_found' using errcode = '22023';
  end if;

  update transfers set
    driver_id = p_driver_id,
    status = 'assigned'
  where id = p_transfer_id and status in ('confirmed', 'assigned')
  returning * into v_transfer;

  if v_transfer.id is null then
    raise exception 'invalid_transfer_status' using errcode = '22023';
  end if;

  return v_transfer;
end;
$$;

-- partner_dispatch is the current assign-driver-and-vehicle RPC (the one
-- TransfersPanel actually calls; partner_assign_driver above is kept only
-- as its older fallback for a stale client). Same driver-capability guard.
create or replace function partner_dispatch(p_transfer uuid, p_driver uuid, p_vehicle uuid)
returns void
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $$
declare company uuid;
begin
  select taxi_company_id into company from public.transfers where id=p_transfer
    and public.is_active_partner_user(taxi_company_id) and status in ('confirmed','assigned') for update;
  if company is null then raise exception 'invalid_transfer'; end if;
  if public.partner_capability(company) = 'driver' then raise exception 'insufficient_privilege' using errcode = '42501'; end if;
  perform 1 from public.transfer_drivers where id=p_driver and service_partner_id=company and active for update;
  if not found then raise exception 'invalid_driver'; end if;
  update public.transfers set driver_id=p_driver,vehicle_id=p_vehicle,status='assigned' where id=p_transfer;
end $$;

-- partner_update_trip_status: a driver may only advance their OWN
-- assigned transfer; any other active partner user keeps today's
-- behavior (can advance any of the company's transfers).
create or replace function partner_update_trip_status(p_transfer_id uuid, p_status text)
returns transfers
language plpgsql
security definer
set search_path = 'public'
as $$
declare
  v_taxi_company_id uuid;
  v_required_status text;
  v_transfer transfers%rowtype;
begin
  if p_status not in ('in_progress', 'completed') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  v_required_status := case when p_status = 'in_progress' then 'assigned' else 'in_progress' end;

  select taxi_company_id into v_taxi_company_id from transfers where id = p_transfer_id;
  if v_taxi_company_id is null then
    raise exception 'transfer_not_found' using errcode = '22023';
  end if;

  if not is_active_partner_user(v_taxi_company_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if partner_capability(v_taxi_company_id) = 'driver' and not exists (
    select 1 from transfers t
    join transfer_drivers td on td.id = t.driver_id
    join service_partner_users spu on spu.id = td.service_partner_user_id
    where t.id = p_transfer_id and spu.auth_user_id = auth.uid() and spu.active
  ) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update transfers set
    status = p_status,
    trip_started_at = case when p_status = 'in_progress' then now() else trip_started_at end,
    trip_completed_at = case when p_status = 'completed' then now() else trip_completed_at end
  where id = p_transfer_id and status = v_required_status
  returning * into v_transfer;

  if v_transfer.id is null then
    raise exception 'invalid_transfer_status' using errcode = '22023';
  end if;

  return v_transfer;
end;
$$;
