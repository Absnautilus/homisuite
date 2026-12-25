-- enforce_guest_request_hotel_integrity() is an integrity check: it reads
-- stays/rooms/request_types/staff_profiles to confirm cross-references
-- agree with the row's own hotel_id, then either raises or passes NEW
-- through unchanged -- it never exposes the looked-up rows to the caller.
--
-- Without SECURITY DEFINER it ran as the invoking role, so its internal
-- "select hotel_id from staff_profiles where id = new.accepted_by" was
-- itself subject to staff_profiles' own RLS (guest_requests_staff_roster_
-- visible(), which -- like current_staff_hotel() before this file's sibling
-- migration -- requires an active Core membership). A genuine PIN-only
-- operatore claiming a request can see their OWN id fine, but this trigger
-- couldn't look up ITS OWN hotel_id to confirm it, so every claim by such
-- an account failed closed with a false "...acceptor_hotel_mismatch" --
-- confirmed live (Farouk / Palazzo Veneziano) immediately after fixing
-- guest_requests' table-level RLS in the migration before this one.
--
-- SECURITY DEFINER is safe here precisely because this function never
-- returns data, only a pass/raise -- the same pattern already used
-- throughout this schema (current_staff_hotel(), has_property_access(),
-- guest_requests_staff_roster_visible() itself, etc.) for exactly this
-- class of "the check needs ground truth, not what the caller's own RLS
-- happens to let them see" problem.
create or replace function public.enforce_guest_request_hotel_integrity()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_stay_hotel_id uuid;
  v_stay_room_number text;
  v_request_type_hotel_id uuid;
  v_creator_hotel_id uuid;
  v_acceptor_hotel_id uuid;
begin
  if tg_op = 'INSERT'
     or new.hotel_id is distinct from old.hotel_id
     or new.stay_id is distinct from old.stay_id
     or new.room_number is distinct from old.room_number then
    if new.stay_id is not null then
      select s.hotel_id, r.room_number
      into v_stay_hotel_id, v_stay_room_number
      from stays s
      join rooms r on r.id = s.room_id
      where s.id = new.stay_id;

      if v_stay_hotel_id is null
         or v_stay_hotel_id is distinct from new.hotel_id
         or v_stay_room_number is distinct from new.room_number then
        raise exception using errcode = '23514', message = 'guest_request_stay_hotel_mismatch';
      end if;
    elsif not exists (
      select 1
      from rooms r
      where r.hotel_id = new.hotel_id
        and r.room_number = new.room_number
    ) then
      raise exception using errcode = '23514', message = 'guest_request_room_hotel_mismatch';
    end if;
  end if;

  if tg_op = 'INSERT'
     or new.hotel_id is distinct from old.hotel_id
     or new.request_type_id is distinct from old.request_type_id then
    select rc.hotel_id into v_request_type_hotel_id
    from request_types rt
    join request_categories rc on rc.id = rt.category_id
    where rt.id = new.request_type_id;

    if v_request_type_hotel_id is null or v_request_type_hotel_id is distinct from new.hotel_id then
      raise exception using errcode = '23514', message = 'guest_request_type_hotel_mismatch';
    end if;
  end if;

  if new.created_by_staff is not null
     and (tg_op = 'INSERT'
          or new.hotel_id is distinct from old.hotel_id
          or new.created_by_staff is distinct from old.created_by_staff) then
    select hotel_id into v_creator_hotel_id
    from staff_profiles
    where id = new.created_by_staff;

    if v_creator_hotel_id is null or v_creator_hotel_id is distinct from new.hotel_id then
      raise exception using errcode = '23514', message = 'guest_request_creator_hotel_mismatch';
    end if;
  end if;

  if new.accepted_by is not null
     and (tg_op = 'INSERT'
          or new.hotel_id is distinct from old.hotel_id
          or new.accepted_by is distinct from old.accepted_by) then
    select hotel_id into v_acceptor_hotel_id
    from staff_profiles
    where id = new.accepted_by;

    if v_acceptor_hotel_id is null or v_acceptor_hotel_id is distinct from new.hotel_id then
      raise exception using errcode = '23514', message = 'guest_request_acceptor_hotel_mismatch';
    end if;
  end if;

  return new;
end;
$function$;
