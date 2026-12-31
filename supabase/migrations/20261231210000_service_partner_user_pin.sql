begin;

-- PIN-based login for a collaboratore (service_partner_users), mirroring
-- staff_profiles' own operatore login -- for a driver or line worker with
-- no email, a manager can create a username+6-digit-PIN login straight
-- from apps/partner's Collaboratori page instead of sending an email
-- invite. Nullable + unique: email-invited/credentials members keep this
-- null; only a PIN account has it set.
alter table service_partner_users
  add column login_username text unique;

comment on column service_partner_users.login_username is
  'Set only for a PIN-based login (create-service-partner-user-pin): the username half of a synthetic ${login_username}@partner.local / 6-digit-PIN auth account. Null for an email-invited or credentials member.';

-- Widened to also report login_username, so Collaboratori can tell a PIN
-- account apart from an email one (and show "Reimposta PIN" only for it).
drop function if exists partner_team();
create function partner_team()
returns table(member uuid, display_name text, capability text, active boolean, me boolean, driver_id uuid, can_view_all_transfers boolean, login_username text)
language sql stable security definer set search_path = 'public', 'pg_temp'
as $$
  select u.id, u.full_name, coalesce(c.capability,'operator'), u.active, u.auth_user_id=auth.uid(), td.id, coalesce(c.can_view_all_transfers, false), u.login_username
  from service_partner_users u
  left join partner_capabilities c on c.member_id=u.id and c.partner_id=u.service_partner_id and c.account_id=u.auth_user_id
  left join transfer_drivers td on td.service_partner_user_id = u.id
  where partner_capability(u.service_partner_id)='manager'
  order by u.full_name
$$;

grant execute on function partner_team() to authenticated;

commit;
