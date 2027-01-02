-- Adds a per-route cancellation policy, so the guest-facing transfer form
-- can show real, hotel-written terms instead of only a generic "this is a
-- request" disclaimer. Free text (nullable: a route with none set falls
-- back to the generic note client-side). Column is covered by the existing
-- transfer_routes_public_read / transfer_routes_admin_write RLS policies
-- (row-level, not column-level), so no policy change is needed.
alter table transfer_routes
  add column cancellation_policy text;

comment on column transfer_routes.cancellation_policy is
  'Free-text cancellation terms shown to guests picking this route. Null = no specific policy set (client falls back to a generic "request pending confirmation" note).';
