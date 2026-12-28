-- Several staff turn out to have BOTH a Core membership and a legacy
-- staff_profiles (PIN) row sharing the same auth.users id at the same
-- property -- direct_message_candidates' plain UNION only collapses
-- byte-identical rows, so these people appeared twice (once per kind),
-- found live-testing the Messaggi module's new-DM picker. Deduplicated by
-- person_id (DISTINCT ON), since the picker only cares who it's
-- messaging, not which identity system got them in the list.

begin;

create or replace function direct_message_candidates(p_property_id uuid)
returns table (person_id uuid, name text, kind text)
language sql stable security definer set search_path = public as $$
  select distinct on (person_id) person_id, name, kind
  from (
    select pr.id as person_id, pr.full_name as name, 'core' as kind
    from memberships m
    join profiles pr on pr.id = m.profile_id
    where m.property_id = p_property_id
      and m.status = 'active'
      and m.profile_id <> (select auth.uid())
      and p_property_id in (select staff_identity_property_ids((select auth.uid())))
    union all
    select sp.auth_user_id, sp.name, 'pin'
    from staff_profiles sp
    join legacy_property_mapping lm on lm.legacy_hotel_id = sp.hotel_id
    where lm.platform_property_id = p_property_id
      and sp.active
      and sp.auth_user_id <> (select auth.uid())
      and p_property_id in (select staff_identity_property_ids((select auth.uid())))
  ) candidates
  order by person_id, name;
$$;

commit;
