-- The new standalone "Messaggi" module is meant to replace WhatsApp for
-- the WHOLE hotel, not just people with Housekeeping access (see the
-- proposal at https://claude.ai/artifact/CQCpxyzfGDJX48VCCZHT6M) --
-- housekeeping_messages' own select/insert policies, written when this was
-- still a Housekeeping-only panel, only ever let in has_permission(...,
-- 'housekeeping.view') or housekeeping_staff_property_access(...). Widened
-- (additively, nothing removed) to also admit anyone with active staff
-- status at the property at all, via the staff_identity_property_ids()
-- helper from the messaging-hub schema migration -- consistent with this
-- table's own existing "not a privacy boundary, one shared log" comment,
-- now extended from "everyone with Housekeeping access" to "everyone on
-- staff".

begin;

drop policy housekeeping_messages_select on housekeeping_messages;
create policy housekeeping_messages_select
  on housekeeping_messages for select to authenticated
  using (
    has_permission(property_id, 'housekeeping.view')
    or housekeeping_staff_property_access(property_id)
    or property_id in (select staff_identity_property_ids((select auth.uid())))
  );

drop policy housekeeping_messages_insert on housekeeping_messages;
create policy housekeeping_messages_insert
  on housekeeping_messages for insert to authenticated
  with check (
    sender_profile_id = (select auth.uid())
    and (
      has_permission(property_id, 'housekeeping.view')
      or housekeeping_staff_property_access(property_id)
      or property_id in (select staff_identity_property_ids((select auth.uid())))
    )
  );

commit;
