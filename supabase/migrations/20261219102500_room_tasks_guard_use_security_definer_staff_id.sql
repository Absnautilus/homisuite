-- Fix for the fix: the self-claim subquery (select sp.id from staff_profiles
-- sp where sp.auth_user_id = auth.uid()) ran as the calling user (this
-- trigger function carries no SECURITY DEFINER), and staff_profiles' own
-- SELECT policy (staff_profiles_select_scoped, gated on
-- guest_requests_staff_roster_visible) does not let a plain operatore read
-- even their own row directly -- so the subquery silently returned NULL,
-- and self-claim never matched. staff_my_context() is already SECURITY
-- DEFINER and already resolves exactly this (the caller's own active
-- staff_profiles.id) correctly -- reuse it instead of re-deriving it.
create or replace function public.housekeeping_room_tasks_guard_staff_columns()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if has_permission(new.property_id, 'housekeeping.manage') then
    return new;
  end if;

  if housekeeping_staff_property_access(new.property_id) then
    if new.priority is distinct from old.priority
      or new.checklist_template_id is distinct from old.checklist_template_id
      or new.do_not_disturb is distinct from old.do_not_disturb
      or new.clean_window_start is distinct from old.clean_window_start
      or new.clean_window_end is distinct from old.clean_window_end
      or new.room_number is distinct from old.room_number
      or new.task_date is distinct from old.task_date
      or new.property_id is distinct from old.property_id
      or (
        new.assigned_staff_id is distinct from old.assigned_staff_id
        and new.assigned_staff_id is distinct from (select staff_id from staff_my_context())
      )
    then
      raise exception 'only housekeeping.manage may change assignment/priority/template fields';
    end if;
    return new;
  end if;

  if new.priority is distinct from old.priority
    or new.assigned_staff_id is distinct from old.assigned_staff_id
    or new.checklist_template_id is distinct from old.checklist_template_id
    or new.do_not_disturb is distinct from old.do_not_disturb
    or new.clean_window_start is distinct from old.clean_window_start
    or new.clean_window_end is distinct from old.clean_window_end
    or new.note is distinct from old.note
    or new.room_number is distinct from old.room_number
    or new.task_date is distinct from old.task_date
    or new.property_id is distinct from old.property_id
  then
    raise exception 'only housekeeping.manage may change assignment/priority/template fields';
  end if;
  return new;
end;
$function$;
