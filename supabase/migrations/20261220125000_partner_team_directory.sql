begin;
-- Additional capabilities only. The first manager is explicitly verified and
-- provisioned by a trusted administrator, never inferred from creation order.
create table public.partner_capabilities (
 member_id uuid primary key references public.service_partner_users on delete cascade,
 partner_id uuid not null references public.service_partners on delete cascade,
 account_id uuid not null references auth.users on delete cascade,
 capability text not null check(capability in ('manager','accounts'))
);
alter table public.partner_capabilities enable row level security;
revoke all on public.partner_capabilities from public,anon,authenticated;
grant select,insert,update,delete on public.partner_capabilities to service_role;

create function public.partner_capability(p_partner uuid) returns text
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(c.capability,'operator') from service_partner_users u
 left join partner_capabilities c on c.member_id=u.id and c.partner_id=u.service_partner_id and c.account_id=u.auth_user_id
 where u.auth_user_id=auth.uid() and u.active and u.service_partner_id=p_partner
$$;
create function public.partner_team() returns table(member uuid,display_name text,capability text,active boolean,me boolean)
language sql stable security definer set search_path=public,pg_temp as $$
 select u.id,u.full_name,coalesce(c.capability,'operator'),u.active,u.auth_user_id=auth.uid()
 from service_partner_users u left join partner_capabilities c
 on c.member_id=u.id and c.partner_id=u.service_partner_id and c.account_id=u.auth_user_id
 where partner_capability(u.service_partner_id)='manager' order by u.full_name
$$;
create function public.partner_set_capability(p_member uuid,p_capability text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare u service_partner_users%rowtype;
begin
 select * into u from service_partner_users where id=p_member and auth_user_id<>auth.uid()
   and partner_capability(service_partner_id)='manager' for update;
 if not found or p_capability not in ('manager','operator','accounts') or (not u.active and p_capability<>'operator')
 then raise exception 'forbidden' using errcode='42501'; end if;
 if p_capability='operator' then
   delete from partner_capabilities where member_id=u.id;
 else
   insert into partner_capabilities values(u.id,u.service_partner_id,u.auth_user_id,p_capability)
   on conflict(member_id) do update set capability=excluded.capability,partner_id=excluded.partner_id,account_id=excluded.account_id;
 end if;
end $$;

-- Removing access or moving a user never transfers elevated privileges.
create function public.clear_partner_capability() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not new.active or (new.auth_user_id,new.service_partner_id) is distinct from (old.auth_user_id,old.service_partner_id)
 then delete from partner_capabilities where member_id=old.id; end if;
 return new;
end $$;
revoke all on function public.clear_partner_capability() from public,anon,authenticated;
create trigger clear_partner_capability after update on public.service_partner_users
 for each row execute function public.clear_partner_capability();

-- Public snapshots never follow subsequent private edits.
create table public.partner_directory (
 partner_id uuid primary key references public.service_partners on delete cascade,
 name text not null, details jsonb not null, published_at timestamptz not null default now()
);
alter table public.partner_directory enable row level security;
revoke all on public.partner_directory from public,anon,authenticated;
grant select on public.partner_directory to anon,authenticated;
create policy directory_read on public.partner_directory for select to anon,authenticated using(true);

create function public.partner_publish(p_partner uuid,p_expected jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare draft jsonb; safe jsonb;
begin
 if partner_capability(p_partner) is distinct from 'manager' then raise exception 'forbidden' using errcode='42501'; end if;
 if p_expected is null then delete from partner_directory where partner_id=p_partner; return; end if;
 select fields into draft from partner_profile_drafts where partner_id=p_partner for update;
 if draft is null or draft<>p_expected then raise exception 'draft_changed'; end if;
 select jsonb_object_agg(key,value) into safe from jsonb_each(draft)
 where key in ('address','phone','email','url','languages','description','dining','specials','experiences','transfer')
 and jsonb_typeof(value)='string';
 if not coalesce(safe @> '{"dining":"yes"}' or safe @> '{"experiences":"yes"}' or safe @> '{"specials":"yes"}'
   or safe @> '{"transfer":"yes"}',false) then raise exception 'missing_module'; end if;
 insert into partner_directory(partner_id,name,details)
 select id,name,safe from service_partners where id=p_partner
 on conflict(partner_id) do update set details=excluded.details,name=excluded.name,published_at=now();
end $$;
revoke all on function public.partner_capability(uuid),public.partner_team(),public.partner_set_capability(uuid,text),public.partner_publish(uuid,jsonb) from public,anon;
grant execute on function public.partner_capability(uuid),public.partner_team(),public.partner_set_capability(uuid,text),public.partner_publish(uuid,jsonb) to authenticated;
-- The original attendance RPC is already deployed. Recheck ownership and
-- confirmation while holding locks until the attendance update commits.
create or replace function public.partner_set_attendance(p_request_id uuid,p_attendance text)
returns public.restaurant_reservation_requests
language plpgsql security definer set search_path=public,pg_temp as $$
declare reservation restaurant_reservation_requests%rowtype;
begin
 if p_attendance is null or p_attendance not in ('pending','arrived','no_show')
 then raise exception 'invalid_attendance' using errcode='22023'; end if;
 select b.* into reservation from restaurant_reservation_requests b
 join restaurants r on (r.id,r.hotel_id)=(b.restaurant_id,b.hotel_id)
 join service_partner_users u on u.service_partner_id=r.partner_id
 where b.id=p_request_id and u.auth_user_id=auth.uid() and u.active
 and hotel_has_module(r.hotel_id,'dining') for update of b for share of r,u;
 if not found then raise exception 'forbidden' using errcode='42501';end if;
 if reservation.confirmation_status<>'confirmed' then
   raise exception 'reservation_not_confirmed' using errcode='22023';
 end if;
 update restaurant_reservation_requests set attendance_status=p_attendance
 where id=p_request_id returning * into reservation;
 return reservation;
end $$;
revoke all on function public.partner_set_attendance(uuid,text) from public,anon;
grant execute on function public.partner_set_attendance(uuid,text) to authenticated;
commit;
