begin;

-- Partner self-service invite: a service_partner's own manager can now
-- invite a new teammate (a driver, say) straight from apps/partner,
-- without going through the hotel. Additive to service_partner_users_manage
-- (hotel staff keep inviting/managing accounts too, unchanged) -- this is
-- the second permissive INSERT policy, and Postgres OR's them together.
-- The actual insert still runs through invite-service-partner-user (see
-- its own updated authorization check), which creates the auth user,
-- sends the invite email, then inserts this row AS the caller -- this
-- policy is what lets that insert succeed for a partner-manager caller.
create policy service_partner_users_manager_insert on service_partner_users for insert to authenticated
  with check (partner_capability(service_partner_id) = 'manager');

-- log_partner_user_created (20261224150810_partner_hub_audit_log.sql)
-- hardcoded actor_profile_id = auth.uid(), on the stated assumption that
-- "apps/partner never creates these rows" -- no longer true as of the
-- policy above. Branches exactly like every other partner-writable
-- trigger already does: a partner-manager caller resolves to their own
-- service_partner_users.id via partner_actor_id (actor_partner_user_id),
-- anyone else is assumed hotel staff (actor_profile_id = auth.uid(), same
-- as before). partner_actor_id returns null for a hotel-staff caller --
-- they have no service_partner_users row at all -- so the branch is exact,
-- not a guess.
create or replace function log_partner_user_created() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  acting_partner_user_id uuid := partner_actor_id(new.service_partner_id);
begin
  insert into audit_logs (actor_profile_id, actor_partner_user_id, service_partner_id, action, target_type, target_id, new_value)
  values (
    case when acting_partner_user_id is null then auth.uid() else null end,
    acting_partner_user_id,
    new.service_partner_id, 'partner_user.created', 'service_partner_user', new.id,
    jsonb_build_object('full_name', new.full_name)
  );
  return new;
end;
$$;

commit;
