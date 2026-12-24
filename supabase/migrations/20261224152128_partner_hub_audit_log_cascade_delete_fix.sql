begin;

-- Fixes a real failure hit during verification: deleting a service_partners
-- row cascades to partner_capabilities/partner_directory, firing these two
-- DELETE-side audit triggers -- but by then the parent service_partners row
-- is already gone from that same cascading delete, so the audit_logs
-- insert's own FK on service_partner_id fails. No feature deletes a partner
-- outright today (everything else is deactivated, not removed), so this is
-- latent rather than live, but it's a real landmine for whenever that
-- changes -- swallow a foreign-key violation here (the delete itself must
-- still succeed) rather than wait to hit it then.
create or replace function log_partner_capability_revoked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, old_value)
  values (
    partner_actor_id(old.partner_id), old.partner_id,
    'partner_capability.revoked', 'partner_capability', old.member_id, jsonb_build_object('capability', old.capability)
  );
  return old;
exception when foreign_key_violation then
  return old;
end;
$$;

create or replace function log_partner_directory_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (actor_partner_user_id, service_partner_id, action, target_type, target_id, old_value)
  values (
    partner_actor_id(old.partner_id), old.partner_id,
    'partner_directory.unpublished', 'partner_directory', old.partner_id, jsonb_build_object('name', old.name)
  );
  return old;
exception when foreign_key_violation then
  return old;
end;
$$;

commit;
