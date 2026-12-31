-- Lets a partner hide a sidebar category they already run (Transfer /
-- Ristorazione / Esperienze / Specials) without touching their catalog or
-- kind -- e.g. "we do dining and transfer but only want the team working
-- out of the Transfer tab for now". This is additive to the existing
-- catalog/kind presence check in apps/partner's own tabItems (which stays
-- as-is): a category only ever shows when it's both actually offered AND
-- not hidden here, so defaulting every column to true changes nothing for
-- anyone until they explicitly turn one off. Impostazioni itself is never
-- gated -- there's no column for it.
begin;

alter table service_partners add column nav_show_transfer boolean not null default true;
alter table service_partners add column nav_show_dining boolean not null default true;
alter table service_partners add column nav_show_experiences boolean not null default true;
alter table service_partners add column nav_show_specials boolean not null default true;

-- Same bridge/reasoning as partner_update_capacity: the only write a
-- partner can make to their own service_partners row, resolving "which
-- partner" from the caller's own active membership rather than trusting an
-- id argument.
create function partner_update_nav_visibility(
  p_show_transfer boolean,
  p_show_dining boolean,
  p_show_experiences boolean,
  p_show_specials boolean
) returns service_partners
language plpgsql security definer set search_path = public as $$
declare
  v_partner_id uuid;
  v_partner service_partners%rowtype;
begin
  select spu.service_partner_id into v_partner_id
    from service_partner_users spu
    where spu.auth_user_id = auth.uid() and spu.active;

  if v_partner_id is null then
    raise exception 'no_active_partner_account' using errcode = '42501';
  end if;

  update service_partners set
    nav_show_transfer = p_show_transfer,
    nav_show_dining = p_show_dining,
    nav_show_experiences = p_show_experiences,
    nav_show_specials = p_show_specials
  where id = v_partner_id
  returning * into v_partner;

  return v_partner;
end;
$$;

revoke all on function partner_update_nav_visibility(boolean, boolean, boolean, boolean) from public;
grant execute on function partner_update_nav_visibility(boolean, boolean, boolean, boolean) to authenticated;

commit;
