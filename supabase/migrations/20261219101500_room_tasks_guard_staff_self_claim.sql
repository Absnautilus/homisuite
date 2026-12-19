-- housekeeping_room_tasks_guard_staff_columns() pre-dates the staff_profiles
-- bridge (housekeeping_staff_property_access): it blocks ANY change to
-- assigned_staff_id/note/etc. unless the caller has housekeeping.manage,
-- which a staff_profiles-only session can never have. That made the staff
-- app's own "prendi in carico" action (claim a room: assigned_staff_id =
-- yourself) and its note field both fail with "only housekeeping.manage
-- may change assignment/priority/template fields" -- found live, via the
-- app's first real end-to-end login.
--
-- Fix: a staff_profiles-bridged caller may now also set assigned_staff_id
-- to their OWN staff_profiles.id (self-claim only, never someone else's)
-- and write a note -- everything else this trigger guards (priority,
-- checklist template, do-not-disturb, cleaning window, room number, date,
-- property) stays manager-only, same as before.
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
