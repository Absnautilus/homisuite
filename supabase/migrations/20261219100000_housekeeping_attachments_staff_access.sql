-- housekeeping_attachments predates the staff_profiles bridge
-- (housekeeping_staff_property_access) that housekeeping_room_tasks and
-- housekeeping_maintenance_tickets already carry -- without this, the new
-- standalone staff app (apps/staff) could see/update its assigned rooms and
-- tickets but never their photos. Same shape as those two tables' own
-- *_select/update policies: has_permission(...) for admin-world callers,
-- OR housekeeping_staff_property_access(...) for staff_profiles callers.
-- Insert gets the same OR-bridge so a cameriera/facchino can actually
-- upload a photo, not just look at ones a manager added; delete stays
-- manager-only (attachments are meant to be immutable evidence once
-- uploaded, per the original migration's own design note).

drop policy if exists housekeeping_attachments_select on housekeeping_attachments;
create policy housekeeping_attachments_select on housekeeping_attachments
  for select
  using (
    has_permission(property_id, 'housekeeping.view')
    or housekeeping_staff_property_access(property_id)
  );

drop policy if exists housekeeping_attachments_insert on housekeeping_attachments;
create policy housekeeping_attachments_insert on housekeeping_attachments
  for insert
  with check (
    has_permission(property_id, 'housekeeping.manage')
    or housekeeping_staff_property_access(property_id)
  );

-- Mirror the same OR-bridge on the storage bucket's own policies, or a
-- staff upload succeeds at the metadata-row insert above and then fails at
-- the actual file write.
drop policy if exists "housekeeping_attachments_storage_select" on storage.objects;
create policy "housekeeping_attachments_storage_select" on storage.objects
  for select
  using (
    bucket_id = 'housekeeping-attachments'
    and (
      has_permission((storage.foldername(name))[1]::uuid, 'housekeeping.view')
      or housekeeping_staff_property_access((storage.foldername(name))[1]::uuid)
    )
  );

drop policy if exists "housekeeping_attachments_storage_insert" on storage.objects;
create policy "housekeeping_attachments_storage_insert" on storage.objects
  for insert
  with check (
    bucket_id = 'housekeeping-attachments'
    and (
      has_permission((storage.foldername(name))[1]::uuid, 'housekeeping.manage')
      or housekeeping_staff_property_access((storage.foldername(name))[1]::uuid)
    )
  );
