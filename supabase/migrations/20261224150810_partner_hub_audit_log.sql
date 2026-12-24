begin;

-- Extends 0014's minimal audit log to Partner Hub's own write paths
-- (service_partner_users, partner_capabilities, partner_receipts,
-- partner_directory, partner_vehicles, transfer_drivers) -- same discipline
-- as 0014 itself: specific write paths, not a generic "log any action"
-- mechanism. Six concrete write paths with no audit trail at all before
-- this: who created/activated/deactivated a partner login, who changed a
-- team member's capability, who recorded a settlement receipt, who
-- published/unpublished a partner to the public directory, who added or
-- paused a vehicle/driver.
--
-- A partner-side action is never performed under Core profile/membership
-- identity -- service_partner_users is its own identity table (see its own
-- migration's header: "isn't hotel staff ... isn't scoped to one hotel's
-- own legacy schema either"), so actor_profile_id's FK to profiles(id)
-- would reject that auth.uid(). A separate actor_partner_user_id column
-- exists alongside it; exactly one of the two is set per row, depending on
-- which identity the actor has.
alter table audit_logs add column service_partner_id uuid references service_partners(id) on delete set null;
alter table audit_logs add column actor_partner_user_id uuid references service_partner_users(id) on delete set null;

create index audit_logs_service_partner_idx on audit_logs (service_partner_id, created_at) where service_partner_id is not null;

-- A partner's own manager/accounts holder can see their own partner's
-- audit trail -- same authority partner_statement() itself already
-- requires for financial visibility (partner_capability() in
-- 20261220125000_partner_team_directory.sql).
create policy audit_logs_partner_select on audit_logs for select to authenticated
  using (service_partner_id is not null and partner_capability(service_partner_id) in ('manager', 'accounts'));

-- Resolves "my own service_partner_users.id for this partner", reused by
-- every partner-side trigger below instead of repeating the subselect.
create function partner_actor_id(p_partner uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from service_partner_users where auth_user_id = auth.uid() and service_partner_id = p_partner;
$$;
revoke all on function partner_actor_id(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- service_partner_users: account created / activated / deactivated.
-- Always a hotel-staff actor (created only via invite-service-partner-user
-- /create-service-partner-user-credentials, deactivated only via the web
-- app's own PartnerAccountsSection -- apps/partner never creates these
-- rows, see partner_team()), so actor_profile_id applies, not
-- actor_partner_user_id.
-- ---------------------------------------------------------------------------
create function log_partner_user_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_profile_id, service_partner_id, action, target_type, target_id, new_value)
  values (auth.uid(), new.service_partner_id, 'partner_user.created', 'service_partner_user', new.id,
    jsonb_build_object('full_name', new.full_name));
  return new;
end;
$$;
create trigger service_partner_users_log_created
  after insert on service_partner_users
  for each row execute function log_partner_user_created();

create function log_partner_user_active_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.active is distinct from old.active then
    insert into audit_logs (actor_profile_id, service_partner_id, action, target_type, target_id, old_value, new_value)
    values (
      auth.uid(), new.service_partner_id,
      case when new.active then 'partner_user.activated' else 'partner_user.deactivated' end,
      'service_partner_user', new.id,
      jsonb_build_object('active', old.active), jsonb_build_object('active', new.active)
    );
  end if;
  return new;
end;
$$;
create trigger service_partner_users_log_active_change
  after update of active on service_partner_users
  for each row execute function log_partner_user_active_change();

-- ---------------------------------------------------------------------------
-- partner_capabilities: team role granted / changed / revoked.
-- partner_set_capability does an upsert (insert on first grant, update on
-- a later change) or a delete (back to the implicit 'operator' default) --
-- covering insert/update/delete here mirrors that exactly.
-- ---------------------------------------------------------------------------
create function log_partner_capability_upsert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, new_value)
  values (
    partner_actor_id(new.partner_id), new.partner_id,
    case when tg_op = 'INSERT' then 'partner_capability.granted' else 'partner_capability.changed' end,
    'partner_capability', new.member_id, jsonb_build_object('capability', new.capability)
  );
  return new;
end;
$$;
create trigger partner_capabilities_log_upsert
  after insert or update on partner_capabilities
  for each row execute function log_partner_capability_upsert();

create function log_partner_capability_revoked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, old_value)
  values (
    partner_actor_id(old.partner_id), old.partner_id,
    'partner_capability.revoked', 'partner_capability', old.member_id, jsonb_build_object('capability', old.capability)
  );
  return old;
end;
$$;
create trigger partner_capabilities_log_revoked
  after delete on partner_capabilities
  for each row execute function log_partner_capability_revoked();

-- ---------------------------------------------------------------------------
-- partner_receipts: a settlement recorded. Insert-only (partner_receipts
-- has no update/delete path at all), so one trigger covers it.
-- ---------------------------------------------------------------------------
create function log_partner_receipt_recorded() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, new_value)
  values (
    partner_actor_id(new.partner_id), new.partner_id,
    'partner_receipt.recorded', 'partner_receipt', new.booking,
    jsonb_build_object('module', new.module, 'amount', new.amount, 'reference', new.reference)
  );
  return new;
end;
$$;
create trigger partner_receipts_log_recorded
  after insert on partner_receipts
  for each row execute function log_partner_receipt_recorded();

-- ---------------------------------------------------------------------------
-- partner_directory: published / updated / unpublished. partner_publish
-- upserts on publish, deletes on unpublish (p_expected is null).
-- ---------------------------------------------------------------------------
create function log_partner_directory_upsert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, new_value)
  values (
    partner_actor_id(new.partner_id), new.partner_id,
    case when tg_op = 'INSERT' then 'partner_directory.published' else 'partner_directory.updated' end,
    'partner_directory', new.partner_id, jsonb_build_object('name', new.name)
  );
  return new;
end;
$$;
create trigger partner_directory_log_upsert
  after insert or update on partner_directory
  for each row execute function log_partner_directory_upsert();

create function log_partner_directory_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, old_value)
  values (
    partner_actor_id(old.partner_id), old.partner_id,
    'partner_directory.unpublished', 'partner_directory', old.partner_id, jsonb_build_object('name', old.name)
  );
  return old;
end;
$$;
create trigger partner_directory_log_removed
  after delete on partner_directory
  for each row execute function log_partner_directory_removed();

-- ---------------------------------------------------------------------------
-- partner_vehicles: created / activated / deactivated.
-- ---------------------------------------------------------------------------
create function log_partner_vehicle_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, new_value)
  values (
    partner_actor_id(new.partner_id), new.partner_id,
    'partner_vehicle.created', 'partner_vehicle', new.id,
    jsonb_build_object('label', new.label, 'seats', new.seats)
  );
  return new;
end;
$$;
create trigger partner_vehicles_log_created
  after insert on partner_vehicles
  for each row execute function log_partner_vehicle_created();

create function log_partner_vehicle_active_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.active is distinct from old.active then
    insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, old_value, new_value)
    values (
      partner_actor_id(new.partner_id), new.partner_id,
      case when new.active then 'partner_vehicle.activated' else 'partner_vehicle.deactivated' end,
      'partner_vehicle', new.id,
      jsonb_build_object('active', old.active), jsonb_build_object('active', new.active)
    );
  end if;
  return new;
end;
$$;
create trigger partner_vehicles_log_active_change
  after update of active on partner_vehicles
  for each row execute function log_partner_vehicle_active_change();

-- ---------------------------------------------------------------------------
-- transfer_drivers: created / activated / deactivated.
-- ---------------------------------------------------------------------------
create function log_partner_driver_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, new_value)
  values (
    partner_actor_id(new.service_partner_id), new.service_partner_id,
    'partner_driver.created', 'transfer_driver', new.id,
    jsonb_build_object('name', new.name, 'phone', new.phone)
  );
  return new;
end;
$$;
create trigger transfer_drivers_log_created
  after insert on transfer_drivers
  for each row execute function log_partner_driver_created();

create function log_partner_driver_active_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.active is distinct from old.active then
    insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, old_value, new_value)
    values (
      partner_actor_id(new.service_partner_id), new.service_partner_id,
      case when new.active then 'partner_driver.activated' else 'partner_driver.deactivated' end,
      'transfer_driver', new.id,
      jsonb_build_object('active', old.active), jsonb_build_object('active', new.active)
    );
  end if;
  return new;
end;
$$;
create trigger transfer_drivers_log_active_change
  after update of active on transfer_drivers
  for each row execute function log_partner_driver_active_change();

revoke all on function log_partner_user_created() from public, anon, authenticated;
revoke all on function log_partner_user_active_change() from public, anon, authenticated;
revoke all on function log_partner_capability_upsert() from public, anon, authenticated;
revoke all on function log_partner_capability_revoked() from public, anon, authenticated;
revoke all on function log_partner_receipt_recorded() from public, anon, authenticated;
revoke all on function log_partner_directory_upsert() from public, anon, authenticated;
revoke all on function log_partner_directory_removed() from public, anon, authenticated;
revoke all on function log_partner_vehicle_created() from public, anon, authenticated;
revoke all on function log_partner_vehicle_active_change() from public, anon, authenticated;
revoke all on function log_partner_driver_created() from public, anon, authenticated;
revoke all on function log_partner_driver_active_change() from public, anon, authenticated;

commit;
