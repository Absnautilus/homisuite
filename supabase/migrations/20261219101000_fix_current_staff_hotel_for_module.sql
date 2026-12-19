-- Bug fix: current_staff_hotel_for_module (which housekeeping_room_tasks'/
-- housekeeping_maintenance_tickets'/housekeeping_attachments' staff-bridge
-- RLS policies all depend on, via housekeeping_staff_property_access) ANDed
-- in has_property_access(platform_property_id) -- but has_property_access
-- is itself defined purely in terms of a `memberships` row for auth.uid().
-- A staff_profiles account has NO memberships row at all (that's the whole
-- point of the staff_profiles/legacy_hotel_id identity world this function
-- exists to bridge from) -- so that AND-condition could never pass, and the
-- bridge was silently inert since the day it was written: no consuming app
-- existed yet to notice, until the new standalone staff app's first live
-- login against this function surfaced it.
--
-- The fix: the module-enabled check (has_module_access, which already
-- degrades to a plain has_module() lookup when no membership exists to
-- override it) is sufficient on its own -- drop the redundant,
-- wrongly-scoped has_property_access call.
create or replace function public.current_staff_hotel_for_module(p_module_slug text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select sp.hotel_id
  from staff_profiles sp
  join legacy_property_mapping m on m.legacy_hotel_id = sp.hotel_id
  where sp.auth_user_id = auth.uid()
    and sp.active
    and has_module_access(m.platform_property_id, p_module_slug)
  limit 1;
$$;
