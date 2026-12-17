-- Reconcile privileges so a database built from this migration history
-- matches production, and close two privilege regressions that the pgTAP
-- suite had been reporting.
--
-- 1. staff_profiles and the smart_inbox_* tables: column-level grants again.
--    20261127174455 granted table-level INSERT/UPDATE to authenticated on
--    the assumption that no grant existed. Column-level grants did exist
--    (20260827122100, 20261107180000 and later), and a table-level grant
--    overrides them. Since then authenticated can write staff_profiles.role
--    (the column 20260827122100 deliberately left out) and every server-
--    stamped smart_inbox column (updated_by, assigned_by, ...), within
--    what RLS allows. REVOKE on the table also drops the column grants, so
--    each column list is re-granted below. The lists match what production
--    has, plus UPDATE on the upsert conflict keys of smart_inbox_settings
--    (property_id) and smart_inbox_agent_preferences (property_id,
--    profile_id). The client upserts both tables, and PostgREST's
--    ON CONFLICT DO UPDATE also sets the key columns. It also adds
--    smart_inbox_templates.categories, which 20261129150000 created to
--    replace `category` without granting it. Those two gaps are the
--    "permission denied" errors 20261127174455 was really fixing. The UPDATE
--    policies' WITH CHECK still stops a row moving to another property or
--    another person.
--
-- 2. save_restaurant_management: callable by staff only. It was executable
--    through PUBLIC, so anon could reach it.
--
-- 3. platform_list_audit_log(int, int): dropped. 20261116110000 added the
--    (int, int, uuid default null) overload next to it, so every two-
--    argument call became ambiguous. The client always passes all three.
--
-- 4. anon table privileges. In production, anon has no table privileges
--    except SELECT on the guest-facing catalog tables below; its default
--    privileges for tables created by postgres were trimmed outside this
--    history. A fresh database built from migrations still gave anon full
--    access to every new table (guest request, order and partner-terms
--    tables included). This sets the same default privileges and the same
--    anon grants explicitly, so CI and production agree. In production the
--    only effect is dropping anon's TRUNCATE/REFERENCES/TRIGGER/MAINTAIN
--    leftovers, which nothing uses.

-- 1 ---------------------------------------------------------------------
revoke insert, update on table public.staff_profiles from authenticated;
grant insert (hotel_id, auth_user_id, name, department, active, login_username)
  on table public.staff_profiles to authenticated;
grant update (hotel_id, auth_user_id, name, department, active, login_username, on_duty)
  on table public.staff_profiles to authenticated;

revoke insert, update on table
  public.smart_inbox_conversations,
  public.smart_inbox_messages,
  public.smart_inbox_drafts,
  public.smart_inbox_templates,
  public.smart_inbox_knowledge_entries,
  public.smart_inbox_settings,
  public.smart_inbox_agent_preferences
from authenticated;

grant update (assigned_to, is_urgent, stay_month, stay_id, notes)
  on table public.smart_inbox_conversations to authenticated;
grant update (status) on table public.smart_inbox_messages to authenticated;
grant update (body) on table public.smart_inbox_drafts to authenticated;

grant insert (property_id, title, body, sort_order, when_to_use, translations, categories)
  on table public.smart_inbox_templates to authenticated;
grant update (title, body, sort_order, when_to_use, translations, categories)
  on table public.smart_inbox_templates to authenticated;

grant insert (property_id, title, content, active, sort_order, category, assistant_note)
  on table public.smart_inbox_knowledge_entries to authenticated;
grant update (title, content, active, sort_order, category, assistant_note)
  on table public.smart_inbox_knowledge_entries to authenticated;

grant insert (property_id, reply_signature, tone, auto_draft, ignored_senders,
              signature_template, allow_property_signature, show_translation,
              enabled_sources, monthly_ai_budget_usd)
  on table public.smart_inbox_settings to authenticated;
grant update (property_id, reply_signature, tone, auto_draft, ignored_senders,
              signature_template, allow_property_signature, show_translation,
              enabled_sources, monthly_ai_budget_usd)
  on table public.smart_inbox_settings to authenticated;

grant insert (property_id, profile_id, tone, instructions, languages)
  on table public.smart_inbox_agent_preferences to authenticated;
grant update (property_id, profile_id, tone, instructions, languages)
  on table public.smart_inbox_agent_preferences to authenticated;

-- 2 ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.proname = 'save_restaurant_management'
      and p.pronamespace = 'public'::regnamespace
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end
$$;

-- 3 ---------------------------------------------------------------------
drop function if exists public.platform_list_audit_log(integer, integer);

-- 4 ---------------------------------------------------------------------
alter default privileges for role postgres in schema public
  revoke all on tables from anon;
alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from authenticated;

revoke all on all tables in schema public from anon;
grant select on table
  public.dining_categories,
  public.dining_guest_tags,
  public.experience_categories,
  public.experiences,
  public.request_categories,
  public.request_types,
  public.restaurant_hours,
  public.restaurant_photos,
  public.restaurants,
  public.special_categories,
  public.specials,
  public.transfer_routes
to anon;
