-- Restores the mansione filter on the Room Request queue.
--
-- 20261225100000 let PIN-only operatori (no Core membership) in by OR-ing
-- "your own hotel" into the select/update/delete policies. Every active
-- staff_profiles row satisfies that, Core members included, so nobody was
-- filtered any more. It also brought back two rules that
-- 20260922072000 and 20261014090000 had removed on purpose: admin/manager
-- rank seeing the full queue, and deletion by anyone who sees a request.
--
-- Now:
--   Core member        own mansione, or the full queue where granted
--                      (reception, sees_full_queue, guest_requests.view_all)
--   PIN-only operatore same if they have a mansione; the whole hotel queue
--                      if they have none, since nothing can route them
--   delete             queue managers only, as in 20260922072000

begin;

-- "PIN-only" means no membership at all covering the property, whatever its
-- status: someone whose membership was suspended or revoked must not fall
-- through to the wider PIN access.
create or replace function public.guest_requests_staff_pin_hotel()
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select m.legacy_hotel_id
  from legacy_property_mapping m
  join properties p on p.id = m.platform_property_id
  where m.legacy_hotel_id = current_staff_hotel_for_module('guest_requests')
    and not exists (
      select 1 from memberships ms
      where ms.profile_id = auth.uid()
        and (ms.property_id = p.id or ms.organization_id = p.organization_id)
    );
$$;

alter policy guest_requests_select_hotel on guest_requests
using (
  (
    hotel_id = current_staff_hotel()
    and (
      current_staff_sees_full_queue()
      or current_staff_job_title_id() = any (assigned_job_title_ids)
    )
  )
  or (
    hotel_id = guest_requests_staff_pin_hotel()
    and (
      current_staff_job_title_id() is null
      or current_staff_sees_full_queue()
      or current_staff_job_title_id() = any (assigned_job_title_ids)
    )
  )
);

alter policy guest_requests_update_hotel on guest_requests
using (
  (
    hotel_id = current_staff_hotel()
    and (
      current_staff_sees_full_queue()
      or current_staff_job_title_id() = any (assigned_job_title_ids)
    )
  )
  or (
    hotel_id = guest_requests_staff_pin_hotel()
    and (
      current_staff_job_title_id() is null
      or current_staff_sees_full_queue()
      or current_staff_job_title_id() = any (assigned_job_title_ids)
    )
  )
)
with check (
  hotel_id = current_staff_hotel()
  or hotel_id = guest_requests_staff_pin_hotel()
);

alter policy guest_requests_delete_hotel on guest_requests
using (
  hotel_id = current_staff_hotel()
  and current_staff_can_manage_housekeeping_queue()
);

commit;
