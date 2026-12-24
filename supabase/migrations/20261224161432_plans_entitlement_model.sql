begin;

-- Fills in 0002_modules.sql's own placeholder ("Reserved for a future
-- billing/plan tier per module; unused in Phase 1" -- property_modules.plan,
-- always NULL, confirmed unused anywhere in the codebase). Data model only:
-- no change to has_module()/has_module_access() or to how enabled/disabled
-- actually works today -- a property_admin still flips property_modules.enabled
-- exactly as before. This just gives "which plan is this property/module on"
-- a real, queryable shape for whenever that gets wired to real billing.

-- ---------------------------------------------------------------------------
-- plans: the sellable catalog. Readable by anyone authenticated (same
-- openness as `modules` itself -- knowing plans exist isn't sensitive);
-- no direct write policy at all, same as `modules`/`property_modules` --
-- every write goes through a platform_* RPC below.
-- ---------------------------------------------------------------------------
create table plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  display_name text not null,
  -- A demo/trial plan is still a real plan (same shape, same
  -- plan_modules composition) -- this flag is just how the UI/reporting
  -- tells "Demo" apart from a real paying tier, nothing structural.
  is_demo boolean not null default false,
  -- Retiring an old tier keeps its history (plan_modules, every
  -- property/property_modules row that ever pointed to it, every
  -- audit_logs row) intact -- active=false just stops it being offered
  -- for new assignments (enforced in the RPCs below, not by RLS).
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger plans_set_updated_at
  before update on plans
  for each row execute function set_updated_at();

alter table plans enable row level security;
revoke all on plans from public, anon, authenticated;
grant select on plans to authenticated;
create policy plans_select on plans for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- plan_modules: which modules a plan includes. A pure composition table,
-- same read-open / RPC-only-write shape as plans itself.
-- ---------------------------------------------------------------------------
create table plan_modules (
  plan_id uuid not null references plans(id) on delete cascade,
  module_id uuid not null references modules(id) on delete cascade,
  primary key (plan_id, module_id)
);

alter table plan_modules enable row level security;
revoke all on plan_modules from public, anon, authenticated;
grant select on plan_modules to authenticated;
create policy plan_modules_select on plan_modules for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- properties.plan_id: the property's base plan. Nullable -- a property with
-- no plan assigned yet (every existing one, today) behaves exactly as now.
-- ---------------------------------------------------------------------------
alter table properties add column plan_id uuid references plans(id);

-- properties_update (has_permission(id, 'core.property.manage')) already
-- lets a property_admin write every column on this row, plan_id included --
-- which plan a property is on is a billing decision, not something the
-- customer's own admin should be able to self-upgrade via a raw PATCH. This
-- guard is the actual authority; platform_set_property_plan below exists
-- only as the clean RPC surface to reach it, checking the same thing again.
create function guard_property_plan_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan_id is distinct from old.plan_id and not is_platform_admin() then
    raise exception 'insufficient_permission' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger properties_guard_plan_change
  before update of plan_id on properties
  for each row execute function guard_property_plan_change();

-- Same shape as 0014's own log_membership_status_change -- a changed
-- plan_id is exactly the kind of thing that table already exists for.
create function log_property_plan_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan_id is distinct from old.plan_id then
    insert into audit_logs (actor_profile_id, property_id, organization_id, action, target_type, target_id, old_value, new_value)
    values (
      auth.uid(), new.id, new.organization_id,
      'property.plan_changed', 'property', new.id,
      jsonb_build_object('plan_id', old.plan_id), jsonb_build_object('plan_id', new.plan_id)
    );
  end if;
  return new;
end;
$$;
create trigger properties_log_plan_change
  after update of plan_id on properties
  for each row execute function log_property_plan_change();

-- ---------------------------------------------------------------------------
-- property_modules.plan -> plan_id: redefines the Phase-1 placeholder
-- (always NULL, confirmed unused anywhere in the app) as a real per-module
-- plan override -- e.g. an add-on tier purchased for just one module, beyond
-- the property's own base plan. Safe type change: every existing row is
-- NULL. This table already has no direct write policy at all (only
-- property_modules_select exists; every real write goes through
-- set_property_module_enabled, a SECURITY DEFINER RPC), so it's already
-- unreachable by an ordinary client regardless of type -- no extra guard
-- trigger needed here the way properties.plan_id needed one.
alter table property_modules rename column plan to plan_id;
alter table property_modules alter column plan_id type uuid using plan_id::uuid;
alter table property_modules add constraint property_modules_plan_id_fkey
  foreign key (plan_id) references plans(id);

create function log_property_module_plan_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan_id is distinct from old.plan_id then
    insert into audit_logs (actor_profile_id, property_id, action, target_type, target_id, old_value, new_value)
    values (
      auth.uid(), new.property_id,
      'property_module.plan_changed', 'property_module', new.id,
      jsonb_build_object('plan_id', old.plan_id), jsonb_build_object('plan_id', new.plan_id)
    );
  end if;
  return new;
end;
$$;
create trigger property_modules_log_plan_change
  after update of plan_id on property_modules
  for each row execute function log_property_module_plan_change();

-- ---------------------------------------------------------------------------
-- Platform-admin RPCs -- the only way to write any of the above.
-- ---------------------------------------------------------------------------
create function platform_create_plan(p_slug text, p_display_name text, p_is_demo boolean default false) returns plans
language plpgsql security definer set search_path = public as $$
declare v_plan plans%rowtype;
begin
  if not is_platform_admin() then raise exception 'insufficient_permission' using errcode = '42501'; end if;
  insert into plans (slug, display_name, is_demo) values (p_slug, p_display_name, p_is_demo)
    returning * into v_plan;
  return v_plan;
end;
$$;

create function platform_set_plan_active(p_plan_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'insufficient_permission' using errcode = '42501'; end if;
  update plans set active = p_active where id = p_plan_id;
end;
$$;

create function platform_set_plan_module(p_plan_id uuid, p_module_id uuid, p_included boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'insufficient_permission' using errcode = '42501'; end if;
  if p_included then
    insert into plan_modules (plan_id, module_id) values (p_plan_id, p_module_id) on conflict do nothing;
  else
    delete from plan_modules where plan_id = p_plan_id and module_id = p_module_id;
  end if;
end;
$$;

create function platform_set_property_plan(p_property_id uuid, p_plan_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'insufficient_permission' using errcode = '42501'; end if;
  update properties set plan_id = p_plan_id where id = p_property_id;
end;
$$;

create function platform_set_property_module_plan(p_property_id uuid, p_module_id uuid, p_plan_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'insufficient_permission' using errcode = '42501'; end if;
  insert into property_modules (property_id, module_id, plan_id)
  values (p_property_id, p_module_id, p_plan_id)
  on conflict (property_id, module_id) do update set plan_id = excluded.plan_id;
end;
$$;

-- Read-only helper: the plan actually governing one property's module
-- (its own override if set, else the property's base plan) -- a clean
-- single call for whenever an admin UI, or has_module_access itself,
-- starts consulting this instead of just reading enabled directly.
create function effective_plan_for_module(p_property_id uuid, p_module_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select pm.plan_id from property_modules pm where pm.property_id = p_property_id and pm.module_id = p_module_id),
    (select p.plan_id from properties p where p.id = p_property_id)
  );
$$;

revoke all on function platform_create_plan(text, text, boolean) from public, anon;
revoke all on function platform_set_plan_active(uuid, boolean) from public, anon;
revoke all on function platform_set_plan_module(uuid, uuid, boolean) from public, anon;
revoke all on function platform_set_property_plan(uuid, uuid) from public, anon;
revoke all on function platform_set_property_module_plan(uuid, uuid, uuid) from public, anon;
revoke all on function effective_plan_for_module(uuid, uuid) from public, anon;
revoke all on function guard_property_plan_change() from public, anon, authenticated;
revoke all on function log_property_plan_change() from public, anon, authenticated;
revoke all on function log_property_module_plan_change() from public, anon, authenticated;

grant execute on function platform_create_plan(text, text, boolean) to authenticated;
grant execute on function platform_set_plan_active(uuid, boolean) to authenticated;
grant execute on function platform_set_plan_module(uuid, uuid, boolean) to authenticated;
grant execute on function platform_set_property_plan(uuid, uuid) to authenticated;
grant execute on function platform_set_property_module_plan(uuid, uuid, uuid) to authenticated;
grant execute on function effective_plan_for_module(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Seed: a Demo plan with every module the platform has today -- the one
-- concrete tier already implied by how demo properties are used (full
-- access, to show the product), everything else is a commercial decision
-- for later, not this migration's to invent.
-- ---------------------------------------------------------------------------
insert into plans (slug, display_name, is_demo) values ('demo', 'Demo', true);
insert into plan_modules (plan_id, module_id)
  select (select id from plans where slug = 'demo'), m.id from modules m;

commit;
