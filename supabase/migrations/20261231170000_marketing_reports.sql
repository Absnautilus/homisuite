-- Apply before deploying the portal clients.
create table public.marketing_records (
 id text primary key,
 body jsonb not null check (jsonb_typeof(body)='object' and body->>'id'=id),
 rev int not null default 1,
 created_at timestamptz not null default now()
);
create table public.portal_reports (
 id uuid primary key,
 author uuid not null,
 source text not null check(source in ('app','partner')),
 area text not null check(length(area)<=80),
 category text not null check(category in ('bug','improvement','feature','feedback','partnership')),
 message text not null check(length(trim(message)) between 1 and 4000),
 reply boolean not null,
 image text check(length(image)<=900000 and image ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'),
 created_at timestamptz not null default now()
);
create index portal_reports_author_date on public.portal_reports(author,created_at);
alter table public.marketing_records enable row level security;
alter table public.portal_reports enable row level security;
revoke all on public.marketing_records,public.portal_reports from public,anon,authenticated;
grant select,insert,update on public.marketing_records to authenticated;
grant select on public.portal_reports to authenticated;
create policy manage_marketing on public.marketing_records for all to authenticated
 using ((select public.platform_has_permission('platform.admins.manage')))
 with check ((select public.platform_has_permission('platform.admins.manage')));
create policy read_reports on public.portal_reports for select to authenticated
 using ((select public.platform_has_permission('platform.admins.manage')));
create function public.submit_portal_report(p_id uuid,p_source text,p_area text,p_category text,p_message text,p_reply boolean,p_image text default null)
 returns void language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Accesso richiesto'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select from public.portal_reports where author=uid and id=p_id) then return; end if;
 if (select count(*) from public.portal_reports where author=uid and created_at>now()-interval '1 hour')>=15 then raise exception 'Limite orario raggiunto'; end if;
 insert into public.portal_reports(id,author,source,area,category,message,reply,image)
 values(p_id,uid,p_source,p_area,p_category,p_message,p_reply,p_image);
 insert into public.marketing_records(id,body)
 values(p_id::text,jsonb_build_object('id',p_id,'j',11,'rev',1,'n',left(trim(p_message),90),'b',p_message,
 'd',to_char(now() at time zone 'Europe/Rome','YYYY-MM-DD'),'a','Nuova','o',p_source,'u',p_area,
 'k',case p_category when 'bug' then 'Problema tecnico' when 'improvement' then 'Miglioramento'
 when 'feature' then 'Nuova funzionalità' when 'feedback' then 'Commento generale' else 'Proposta di collaborazione' end,
 'report',p_id,'time',floor(extract(epoch from now())*1000)));
end $$;
revoke all on function public.submit_portal_report(uuid,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.submit_portal_report(uuid,text,text,text,text,boolean,text) to authenticated;
