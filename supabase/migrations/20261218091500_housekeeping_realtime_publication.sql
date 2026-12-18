-- housekeeping_room_tasks and its supporting tables were never added to the
-- supabase_realtime publication (puballtables = false on this project), so
-- every subscribeToRoomTasks()/subscribeToChecklistTemplates() postgres_changes
-- subscription in apps/web silently receives nothing -- same class of bug
-- as 20261208090000_transfers_realtime_publication.sql. Caught live: after
-- a successful "Inizia pulizia" update (200 OK, row changed), the UI kept
-- showing the stale pre-update state until a manual reload.
begin;

alter publication supabase_realtime add table
  housekeeping_room_tasks,
  housekeeping_checklist_templates,
  housekeeping_checklist_items,
  housekeeping_room_checklist_overrides;

commit;
