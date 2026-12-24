begin;

-- 20261224170000_partner_self_service_invite's own INSERT policy wasn't
-- enough on its own: invite-service-partner-user's insert asks for the new
-- row back (.select('id').single(), i.e. INSERT ... RETURNING under the
-- hood), and Postgres re-checks the inserted row against this table's
-- SELECT policies to decide what RETURNING is allowed to hand back --
-- failing that re-check raises the exact same "new row violates row-level
-- security policy" text as a WITH CHECK failure, which is what made this
-- look like an INSERT problem while first verifying it live (confirmed by
-- reproducing the same error with a plain `insert ... returning id`, then
-- watching it disappear once `returning` was dropped).
--
-- A manager could already read their OWN row (service_partner_users_self_read)
-- but not a brand new teammate's, whose auth_user_id is someone else's.
-- This is the same visibility the "Collaboratori" list already shows a
-- manager through partner_team() (a security-definer RPC, so it never
-- needed a table-level SELECT policy before) -- just extended to plain
-- table reads too, for exactly the rows that RPC already exposes to them.
create policy service_partner_users_manager_read on service_partner_users for select to authenticated
  using (partner_capability(service_partner_id) = 'manager');

commit;
