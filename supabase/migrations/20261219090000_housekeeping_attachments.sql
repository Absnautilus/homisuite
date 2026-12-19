-- PDF/image attachments for Ordini e fornitori, Manutenzione and Pulizia
-- camera. One shared table across all three (entity_type/entity_id,
-- polymorphic -- no FK, same "soft reference" tradeoff as maintenance
-- tickets' origin_guest_request_id) rather than three near-identical
-- tables, since the upload/list/delete UI and RLS shape are identical.
-- A private Storage bucket (never public: these can be supplier invoices
-- or a photo of a damaged room, not guest-facing product photos like
-- Specials' own bucket) -- served via signed URLs, gated the same way as
-- the metadata row: has_permission() on the property_id folder segment.

begin;

create table housekeeping_attachments (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  entity_type text not null check (entity_type in ('supplier_order', 'maintenance_ticket', 'room_task')),
  entity_id uuid not null,
  storage_path text not null unique,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 200),
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes int not null check (size_bytes >= 0 and size_bytes <= 10485760),
  created_at timestamptz not null default now(),
  created_by uuid references profiles(id)
);

create index housekeeping_attachments_entity_idx on housekeeping_attachments(property_id, entity_type, entity_id);

alter table housekeeping_attachments enable row level security;

create policy housekeeping_attachments_select on housekeeping_attachments for select to authenticated
  using (has_permission(property_id, 'housekeeping.view'));
create policy housekeeping_attachments_insert on housekeeping_attachments for insert to authenticated
  with check (has_permission(property_id, 'housekeeping.manage'));
create policy housekeeping_attachments_delete on housekeeping_attachments for delete to authenticated
  using (has_permission(property_id, 'housekeeping.manage'));

revoke all on table housekeeping_attachments from public, anon, authenticated;
grant select on table housekeeping_attachments to authenticated;
grant insert (property_id, entity_type, entity_id, storage_path, file_name, content_type, size_bytes, created_by) on table housekeeping_attachments to authenticated;
grant delete on table housekeeping_attachments to authenticated;

alter publication supabase_realtime add table housekeeping_attachments;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('housekeeping-attachments', 'housekeeping-attachments', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Path convention: <property_id>/<entity_type>/<entity_id>/<filename> --
-- the first folder segment is the property_id these policies check.
create policy housekeeping_attachments_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'housekeeping-attachments' and has_permission((storage.foldername(name))[1]::uuid, 'housekeeping.view'));
create policy housekeeping_attachments_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'housekeeping-attachments' and has_permission((storage.foldername(name))[1]::uuid, 'housekeeping.manage'));
create policy housekeeping_attachments_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'housekeeping-attachments' and has_permission((storage.foldername(name))[1]::uuid, 'housekeeping.manage'));

commit;
