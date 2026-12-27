-- postgres_changes subscriptions (both apps' subscribeToHousekeepingMessages)
-- silently never fire without this -- housekeeping_room_tasks/
-- housekeeping_inventory_items were already in this publication from
-- earlier work, but this brand-new table wasn't added to it.
alter publication supabase_realtime add table housekeeping_messages;
