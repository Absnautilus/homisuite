begin;
-- Draft only. Catalog publication and account entitlements are separate.
create table public.partner_profile_drafts (
  partner_id uuid primary key references public.service_partners(id) on delete cascade,
  fields jsonb not null check (jsonb_typeof(fields) = 'object' and octet_length(fields::text) <= 32768)
);
alter table public.partner_profile_drafts enable row level security;
revoke all on public.partner_profile_drafts from public, anon, authenticated;
grant select, insert, update on public.partner_profile_drafts to authenticated;
create policy partner_own_draft on public.partner_profile_drafts
  for all to authenticated
  using (public.is_active_partner_user(partner_id))
  with check (public.is_active_partner_user(partner_id));
commit;
