-- 20261218130000 widened suppliers' update grant to include the new email
-- column but forgot insert -- createSupplier's insert({ ...email }) failed
-- with "permission denied for table housekeeping_suppliers" (Postgres's
-- column-privilege error, caught live during verification).
grant insert (email) on table housekeeping_suppliers to authenticated;
