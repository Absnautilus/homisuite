-- Fase 5 (Homisuite Roadmap), step 4 follow-up -- transfer_requests/
-- transfers/transfer_routes were never added to the supabase_realtime
-- publication (puballtables = false on this project), so every
-- subscribeToRequests/subscribeToTransfers/subscribeToRoutes channel this
-- step wires up connects but never actually receives a postgres_changes
-- event -- same silent gap found to affect most of the app's other
-- subscribeToX helpers too (only guest_requests/dining_categories/
-- restaurants are currently registered, apparently added by hand via the
-- dashboard rather than a migration, which is why grep found nothing).
-- Scoped here to just this module's own three tables -- registering every
-- other module's tables is a separate, larger cleanup, not this step's job.
begin;

alter publication supabase_realtime add table transfer_requests, transfers, transfer_routes;

commit;
