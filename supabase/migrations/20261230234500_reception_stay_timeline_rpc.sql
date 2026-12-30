-- Reception R5: Guest & Stay Operations view.
--
-- One RPC that aggregates everything already linked to a stay via its own
-- stay_id column (guest_requests, Dining, Experiences, Specials, Transfer --
-- all five already carry it, Transfer most recently via this session's own
-- Transfer stay_id linkage work) into one normalized timeline shape. Same
-- bridging reasoning as reception_today_summary/reception_room_board:
-- guest_requests' own RLS is staff_profiles-gated, the other four are
-- already property_id-reachable via has_permission, so a single
-- SECURITY DEFINER function resolving the legacy hotel itself (gated on
-- has_permission(property_id, 'reception.view')) is simpler and safer than
-- five different client-side query paths with five different permission
-- shapes.
--
-- Returns zero rows when not entitled/permitted, or when p_stay_id doesn't
-- belong to this property's hotel -- never partial/wrong-tenant data.

begin;

create function reception_stay_timeline(p_property_id uuid, p_stay_id uuid)
returns table (module text, item_id uuid, occurred_at timestamptz, title text, status text, detail text)
language sql stable security definer set search_path = public as $$
  with ctx as (
    select m.legacy_hotel_id as hotel_id
    from legacy_property_mapping m
    where m.platform_property_id = p_property_id
      and has_property_access(p_property_id)
      and has_permission(p_property_id, 'reception.view')
      and exists (select 1 from stays s where s.id = p_stay_id and s.hotel_id = m.legacy_hotel_id)
  )
  select 'guest_requests' as module, gr.id as item_id, gr.created_at as occurred_at, coalesce(rt.name, 'Richiesta camera') as title, gr.status::text as status, gr.note as detail
  from guest_requests gr
  join ctx on gr.hotel_id = ctx.hotel_id
  left join request_types rt on rt.id = gr.request_type_id
  where gr.stay_id = p_stay_id

  union all
  select 'dining', d.id, d.created_at, coalesce(d.custom_restaurant_name, r.name, 'Ristorazione'), coalesce(d.confirmation_status, 'in_attesa'), d.special_requests
  from restaurant_reservation_requests d
  join ctx on d.hotel_id = ctx.hotel_id
  left join restaurants r on r.id = d.restaurant_id
  where d.stay_id = p_stay_id

  union all
  select 'experiences', e.id, e.created_at, coalesce(ex.name, 'Esperienza'), coalesce(e.confirmation_status, 'in_attesa'), e.special_requests
  from experience_reservation_requests e
  join ctx on e.hotel_id = ctx.hotel_id
  left join experiences ex on ex.id = e.experience_id
  where e.stay_id = p_stay_id

  union all
  select 'specials', so.id, so.created_at, coalesce(sp.name, 'Specials'), so.status, so.note
  from special_orders so
  join ctx on so.hotel_id = ctx.hotel_id
  left join specials sp on sp.id = so.special_id
  where so.stay_id = p_stay_id

  union all
  select 'transfers', tr.id, tr.created_at, concat_ws(' → ', nullif(tr.route_from, ''), nullif(tr.route_to, '')), tr.status, tr.notes
  from transfer_requests tr
  join ctx on tr.hotel_id = ctx.hotel_id
  where tr.stay_id = p_stay_id

  order by occurred_at desc;
$$;

revoke all on function reception_stay_timeline(uuid, uuid) from public;
grant execute on function reception_stay_timeline(uuid, uuid) to authenticated;

comment on function reception_stay_timeline(uuid, uuid) is
  'Reception''s Ospiti e soggiorni view: every guest_requests/Dining/Experiences/Specials/Transfer row already linked to this stay via its own stay_id, normalized into one timeline shape. Gated on has_permission(property_id, ''reception.view''), bridged to the legacy hotel directly (not through staff_profiles).';

commit;
