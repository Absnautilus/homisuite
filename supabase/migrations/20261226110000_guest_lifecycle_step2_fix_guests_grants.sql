-- The guests table (step 1 migration) never received base table grants for the
-- authenticated role, so RLS policies on it were unreachable (permission denied
-- for table guests, independent of RLS).
grant select, insert, update, delete on public.guests to authenticated;
