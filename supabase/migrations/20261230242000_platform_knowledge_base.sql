-- Platform: Informazioni section.
--
-- Promotes smart_inbox_knowledge_entries from a Smart-Inbox-only concept to
-- a Platform-level one, readable/writable by any authorized staff member
-- regardless of which modules are entitled -- the same table (no new
-- schema, no data migration needed), just two new CORE permissions
-- (module_id null, like core.property.manage) and a widened RLS policy.
--
-- Additive only: the existing smart_inbox.view/smart_inbox.manage checks
-- stay in place (Smart Inbox itself keeps working unchanged), the new
-- platform.knowledge.* checks are OR'd in alongside them.
--
-- Role grants mirror smart_inbox.*'s own split exactly (receptionist:
-- view only; manager/property_admin/organization_admin: view+manage).

begin;

insert into permissions (slug, module_id) values
  ('platform.knowledge.view', null),
  ('platform.knowledge.manage', null)
on conflict (slug) do nothing;

insert into role_permissions (role_id, permission_id)
select role.id, permission.id
from roles role
join permissions permission on true
where (role.slug, permission.slug) in (
  ('receptionist', 'platform.knowledge.view'),
  ('manager', 'platform.knowledge.view'),
  ('manager', 'platform.knowledge.manage'),
  ('property_admin', 'platform.knowledge.view'),
  ('property_admin', 'platform.knowledge.manage'),
  ('organization_admin', 'platform.knowledge.view'),
  ('organization_admin', 'platform.knowledge.manage')
)
on conflict (role_id, permission_id) do nothing;

drop policy smart_inbox_knowledge_entries_select on smart_inbox_knowledge_entries;
create policy smart_inbox_knowledge_entries_select on smart_inbox_knowledge_entries for select to authenticated
  using (has_permission(property_id, 'smart_inbox.view') or has_permission(property_id, 'platform.knowledge.view'));

drop policy smart_inbox_knowledge_entries_insert on smart_inbox_knowledge_entries;
create policy smart_inbox_knowledge_entries_insert on smart_inbox_knowledge_entries for insert to authenticated
  with check (has_permission(property_id, 'smart_inbox.manage') or has_permission(property_id, 'platform.knowledge.manage'));

drop policy smart_inbox_knowledge_entries_update on smart_inbox_knowledge_entries;
create policy smart_inbox_knowledge_entries_update on smart_inbox_knowledge_entries for update to authenticated
  using (has_permission(property_id, 'smart_inbox.manage') or has_permission(property_id, 'platform.knowledge.manage'))
  with check (has_permission(property_id, 'smart_inbox.manage') or has_permission(property_id, 'platform.knowledge.manage'));

drop policy smart_inbox_knowledge_entries_delete on smart_inbox_knowledge_entries;
create policy smart_inbox_knowledge_entries_delete on smart_inbox_knowledge_entries for delete to authenticated
  using (has_permission(property_id, 'smart_inbox.manage') or has_permission(property_id, 'platform.knowledge.manage'));

comment on table smart_inbox_knowledge_entries is
  'The hotel''s own facts (services, hours, policies, FAQs), readable by Smart Inbox''s AI pipeline and promoted to a Platform-level "Informazioni" section any authorized staff member can read/edit via platform.knowledge.view/manage, independent of which modules are entitled.';

commit;
