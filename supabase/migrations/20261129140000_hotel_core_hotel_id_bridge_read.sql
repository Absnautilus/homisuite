-- core_hotel_id_for_property (the bridge useCoreHotel() calls to find which
-- hotel a Core property maps to, before the frontend queries rooms/stays at
-- all) only recognized core.property.manage/core.staff.manage. The
-- granular core.rooms.read/core.stays.read capabilities added by
-- 20261129130000 let a receptionist read rooms/stays via RLS, but they'd
-- never get past this bridge first -- "not mapped to a Core hotel or
-- missing permission" before RLS ever had a say. Extended the same
-- additive way 20261109213000 already extended it for core.staff.manage:
-- no existing grantee loses access.
begin;

create or replace function public.core_hotel_id_for_property(p_property_id uuid)
returns uuid language sql stable security definer
set search_path = ''
as $$
  select lm.legacy_hotel_id
  from public.legacy_property_mapping lm
  where lm.platform_property_id = p_property_id
    and auth.uid() is not null
    and (
      public.profile_has_permission(auth.uid(), p_property_id, 'core.property.manage')
      or public.profile_has_permission(auth.uid(), p_property_id, 'core.staff.manage')
      or public.profile_has_permission(auth.uid(), p_property_id, 'core.rooms.read')
      or public.profile_has_permission(auth.uid(), p_property_id, 'core.stays.read')
    )
  limit 1
$$;
revoke all on function public.core_hotel_id_for_property(uuid) from public, anon;
grant execute on function public.core_hotel_id_for_property(uuid) to authenticated;

commit;
