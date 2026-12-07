-- Fase 5 (Homisuite Roadmap), step 4 -- Transfer admin UI + accounting/
-- commission. Two small, additive RLS fixes clear the way for apps/web's
-- staff-facing module (service_partner_terms/transfer_drivers were both
-- still gated the way service_partners/service_partner_users themselves
-- were before 20261207180000's own fix) -- everything else the admin UI
-- needs (transfer_routes CRUD, transfer_requests review, transfers list,
-- set_primary_taxi_company) already has the right RLS/RPCs from steps 1-3.
begin;

-- service_partner_terms is explicitly documented as generic cross-module
-- infrastructure ("so a future partner kind needs no new table for this",
-- see 20261206120000's own header) -- that future case is this module.
-- Same widening as service_partners_manage/service_partner_users_manage.
drop policy service_partner_terms_admin_write on service_partner_terms;
create policy service_partner_terms_admin_write on service_partner_terms for all to authenticated
  using (
    has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage')
  )
  with check (
    has_permission(legacy_hotel_property_id(hotel_id), 'dining.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'experiences.manage')
    or has_permission(legacy_hotel_property_id(hotel_id), 'transfers.manage')
  );

-- transfer_drivers_manage (20261207190000) is partner-only (is_active_partner_user)
-- -- the admin UI's own Trasferimenti tab needs to show which driver is on
-- a transfer without exposing anything else about transfer_drivers to
-- staff. Additive select-only, scoped to drivers actually referenced by a
-- transfer at a hotel the caller can already view (mirrors
-- restaurants_partner_read's own one-directional-extension shape, just
-- read the other way: staff reading partner-owned data instead of a
-- partner reading staff-owned data).
create policy transfer_drivers_staff_read on transfer_drivers for select to authenticated
  using (
    exists (
      select 1 from transfers t
      where t.driver_id = transfer_drivers.id
        and has_permission(legacy_hotel_property_id(t.hotel_id), 'transfers.view')
    )
  );

commit;
