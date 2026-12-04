-- 20261127174455 granted table-wide `update` on smart_inbox_messages and
-- smart_inbox_drafts to authenticated, intending to fix a real missing-grant
-- bug (its own title names smart_inbox_staff_profiles, and it swept these
-- two tables in defensively) -- but the narrow, correct grants it was
-- trying to add already existed from the start (20261107180000: `update
-- (status)` on messages, `update (body)` on drafts), and both are still the
-- only columns any client code ever writes directly
-- (apps/web/src/modules/smart-inbox/api.ts's setMessageStatus/
-- saveDraftBody). The blanket grant just widened the writable surface to
-- every column -- including guest_details/source (messages) and
-- translation/signed_as (drafts), which the design intends as
-- Edge-Function-only (service-role, bypasses RLS entirely) -- re-breaking
-- test 090's own "AI output and channel are written only by the Edge
-- Functions" assertion. RLS's row-level USING/WITH CHECK was never the
-- issue here; this is purely a column-grant hygiene fix, revoking back to
-- the pre-existing, already-sufficient narrow grants.
begin;

revoke update on table public.smart_inbox_messages from authenticated;
revoke update on table public.smart_inbox_drafts from authenticated;

-- Re-grant the narrow columns directly: confirmed live (information_schema.
-- column_privileges) that the original 20261107180000 column grants no
-- longer exist independently of the table-wide one just revoked -- a plain
-- revoke of the blanket grant would have left authenticated with NO update
-- access at all, breaking setMessageStatus/saveDraftBody
-- (apps/web/src/modules/smart-inbox/api.ts), the only two columns any
-- client code writes directly.
grant update (status) on table public.smart_inbox_messages to authenticated;
grant update (body) on table public.smart_inbox_drafts to authenticated;

commit;
