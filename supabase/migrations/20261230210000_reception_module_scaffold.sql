-- Reception R1: module registration only. Registers the `reception` module
-- and its two capabilities (view/manage) so property_modules/has_permission
-- gate it the same way every other module is gated. No new tables yet --
-- Today/Shift Handover/Room Operations/Guest & Stay Operations/Incidents/
-- Lost & Found each bring their own schema in later migrations, same
-- incremental approach Housekeeping's own module took (ops_module first,
-- feature tables after).
--
-- Deliberately property_id-native, no legacy_hotel_id bridge: Reception
-- reads across already-property-scoped data (Core rooms/stays/guests,
-- Turni shifts, guest_requests) plus its own future tables, never a
-- legacy per-hotel staff_profiles table the way Dining/Experiences/
-- Specials still do.
--
-- Status 'in_development': this is the MVP build, not yet ready to be
-- offered for a property to turn on via ModulesPage -- flips to 'active'
-- once the Today workspace (R2) ships.

begin;

insert into modules (slug, display_name, status) values
  ('reception', 'Reception', 'in_development')
on conflict (slug) do update set
  display_name = excluded.display_name;

insert into permissions (slug, module_id)
select capability.slug, module.id
from modules module
cross join (values
  ('reception.view'),
  ('reception.manage')
) as capability(slug)
where module.slug = 'reception'
on conflict (slug) do update set module_id = excluded.module_id;

-- Unlike Housekeeping (where receptionist only views and managers manage),
-- Reception is the receptionist's own module -- front-office staff operate
-- it directly day to day, so receptionist gets both capabilities.
insert into role_permissions (role_id, permission_id)
select role.id, permission.id
from roles role
join permissions permission on true
where (role.slug, permission.slug) in (
  ('receptionist', 'reception.view'),
  ('receptionist', 'reception.manage'),
  ('manager', 'reception.view'),
  ('manager', 'reception.manage'),
  ('property_admin', 'reception.view'),
  ('property_admin', 'reception.manage'),
  ('organization_admin', 'reception.view'),
  ('organization_admin', 'reception.manage')
)
on conflict (role_id, permission_id) do nothing;

commit;
