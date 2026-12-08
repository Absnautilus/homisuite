-- 20261208090000_transfers_realtime_publication (Fase 5 -- Homisuite
-- Roadmap, "Transfer", step 4 follow-up): transfer_requests/transfers/
-- transfer_routes must be registered on supabase_realtime so the admin
-- UI's subscribeToRequests/subscribeToTransfers/subscribeToRoutes
-- channels actually receive postgres_changes events (this project's
-- publication is NOT for-all-tables -- see the migration's own header).
begin;
create extension if not exists pgtap;
select plan(3);

select ok(
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'transfer_requests'),
  'transfer_requests is registered on supabase_realtime'
);
select ok(
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'transfers'),
  'transfers is registered on supabase_realtime'
);
select ok(
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'transfer_routes'),
  'transfer_routes is registered on supabase_realtime'
);

select * from finish();
rollback;
