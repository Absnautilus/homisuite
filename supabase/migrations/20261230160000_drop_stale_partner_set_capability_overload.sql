-- The previous 2-arg partner_set_capability stayed as a separate overload
-- after CREATE OR REPLACE added the new 3-arg (p_driver_id) version in the
-- prior migration -- Postgres treats differing argument lists as
-- different functions, so the old one never got replaced, and calling it
-- with just 2 args would now be ambiguous against the new one's defaulted
-- 3rd param. Drop it; every caller already needs the 3-arg version to
-- pass a driver role.
drop function if exists partner_set_capability(uuid, text);
