-- Same discovery as the room_tasks guard fix (see that migration's own
-- header): this ticket trigger already left assigned_staff_id/note/status
-- unguarded (so claiming and resolving a ticket already worked for a
-- staff_profiles session), but priority was still manager-only -- and the
-- mockup the user approved explicitly has the facchino/manutentore set a
-- ticket's priority themselves (they're the one who can see how urgent it
-- actually is). title/room_number/area/origin_guest_request_id/property_id
-- stay manager-only.
create or replace function public.housekeeping_maintenance_tickets_guard_staff_columns()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if has_permission(new.property_id, 'housekeeping.manage') then
    return new;
  end if;

  if housekeeping_staff_property_access(new.property_id) then
    if new.title is distinct from old.title
      or new.room_number is distinct from old.room_number
      or new.area is distinct from old.area
      or new.origin_guest_request_id is distinct from old.origin_guest_request_id
      or new.property_id is distinct from old.property_id
    then
      raise exception 'only housekeeping.manage may change title/priority/location/origin';
    end if;
    return new;
  end if;

  if new.title is distinct from old.title
    or new.priority is distinct from old.priority
    or new.room_number is distinct from old.room_number
    or new.area is distinct from old.area
    or new.origin_guest_request_id is distinct from old.origin_guest_request_id
    or new.property_id is distinct from old.property_id
  then
    raise exception 'only housekeeping.manage may change title/priority/location/origin';
  end if;
  return new;
end;
$function$;
