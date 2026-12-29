-- search_hotel_directory's `returns table (id uuid, name text)` puts an
-- `id` PL/pgSQL variable in scope for the whole function body -- the
-- directory_access check's bare `where id = v_partner_id` collided with
-- that (and with service_partners.id), raising "column reference id is
-- ambiguous" (42702) on every real call. Found live while verifying the
-- partner-initiated directory search; search_partner_directory's own
-- equivalent check never hit this because it always qualifies its
-- columns (sp.id, req.service_partner_id). Same fix here: qualify it.
create or replace function search_hotel_directory(p_query text default null)
returns table (id uuid, name text)
language plpgsql
stable
security definer
set search_path = 'public', 'pg_temp'
as $$
declare
  v_partner_id uuid;
begin
  select service_partner_id into v_partner_id
  from service_partner_users where auth_user_id = auth.uid() and active
  limit 1;
  if v_partner_id is null then
    raise exception 'Nessuna attività collegata a questo account.';
  end if;
  if not exists (select 1 from service_partners sp where sp.id = v_partner_id and sp.directory_access) then
    raise exception 'La ricerca hotel non è attiva per questo account.';
  end if;

  return query
    select h.id, h.name
    from hotels h
    where h.active
      and (p_query is null or h.name ilike '%' || p_query || '%')
      and not exists (
        select 1 from service_partner_hotel_requests req
        where req.hotel_id = h.id and req.service_partner_id = v_partner_id and req.status in ('pending', 'accepted')
      )
    order by h.name
    limit 50;
end;
$$;
