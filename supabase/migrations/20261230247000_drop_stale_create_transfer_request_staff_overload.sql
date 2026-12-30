-- 20261230200000_transfers_stay_link added p_stay_id to
-- create_transfer_request_staff with `create or replace`. A new argument
-- means a new signature, so that created a second function next to the one
-- from 20261208120000 instead of replacing it. Any call that omits p_stay_id
-- matches both and fails as ambiguous. Drop the old one.
begin;

drop function create_transfer_request_staff(
  uuid, text, text, int, date, time, text, text, text,
  text, text, text, text, int, int, int, int, uuid, text, time, text, text, text, text
);

-- The new signature never got the old one's grants, so it kept the default
-- execute privileges. It checks transfers.view itself; this restores the
-- original staff-only access.
revoke all on function create_transfer_request_staff(
  uuid, text, text, int, date, time, text, text, text,
  text, text, text, text, int, int, int, int, uuid, text, time, text, text, text, text, uuid
) from public, anon;
grant execute on function create_transfer_request_staff(
  uuid, text, text, int, date, time, text, text, text,
  text, text, text, text, int, int, int, int, uuid, text, time, text, text, text, text, uuid
) to authenticated;

commit;
