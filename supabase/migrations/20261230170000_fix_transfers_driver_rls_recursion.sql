-- transfers_partner_read querying transfer_drivers directly closed a cycle
-- with the pre-existing transfer_drivers_staff_read policy (which queries
-- transfers), causing "infinite recursion detected in policy for relation
-- transfers". Move the driver-ownership check into a SECURITY DEFINER
-- function, same pattern as is_active_partner_user/partner_capability,
-- which bypasses RLS on the tables it reads and so can't recurse back in.
create or replace function partner_is_my_assigned_driver(p_driver_id uuid)
returns boolean
language sql stable security definer set search_path = 'public', 'pg_temp'
as $$
  select exists (
    select 1 from transfer_drivers td
    join service_partner_users spu on spu.id = td.service_partner_user_id
    where td.id = p_driver_id and spu.auth_user_id = auth.uid() and spu.active
  );
$$;

grant execute on function partner_is_my_assigned_driver(uuid) to authenticated;

drop policy transfers_partner_read on transfers;
create policy transfers_partner_read on transfers
  for select to authenticated
  using (
    (taxi_company_id is not null) and (
      (is_active_partner_user(taxi_company_id) and coalesce(partner_capability(taxi_company_id), 'operator') <> 'driver')
      or (
        coalesce(partner_capability(taxi_company_id), 'operator') = 'driver'
        and driver_id is not null
        and partner_is_my_assigned_driver(driver_id)
      )
    )
  );
