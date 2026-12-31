-- partner_catalog() (20261220121000_partner_services.sql) is what
-- ServicesPanel.tsx actually shows a partner as "Commissione X%" per
-- catalog item -- it was never updated when the per-item override
-- (20261231220000_experiences_specials_commission_override.sql) landed on
-- experiences/specials, so a partner would see the hotel's general
-- agreement there even for an item whose own override now applies, out of
-- step with what compute_experience_commission/compute_special_commission
-- and partner_statement() already charge and report. Same coalesce
-- precedence as those two: the item's own override first, the general
-- agreement as fallback.
begin;

create or replace function partner_catalog() returns table(
  module text, item uuid, name text, hotel text, rate numeric, basis text, method text
) language sql stable security definer set search_path=public,pg_temp as $$
  with catalog as (
    select 'dining' module, id, name, hotel_id, partner_id,
      null::numeric commission_rate, null::text commission_basis, null::text commission_type
    from restaurants
    union all
    select 'experiences', id, name, hotel_id, partner_id, commission_rate, commission_basis, commission_type
    from experiences
    union all
    select 'specials', id, name, hotel_id, partner_id, commission_rate, commission_basis, commission_type
    from specials
  )
  select c.module, c.id, c.name, h.name,
    coalesce(c.commission_rate, t.commission_rate),
    coalesce(c.commission_basis, t.commission_basis),
    coalesce(c.commission_type, t.commission_type)
  from catalog c join hotels h on h.id=c.hotel_id
  left join service_partner_terms t on t.hotel_id=c.hotel_id and t.service_partner_id=c.partner_id
    and t.commercial_agreement='partner_commission'
  where is_active_partner_user(c.partner_id) and hotel_has_module(c.hotel_id,c.module)
$$;

commit;
