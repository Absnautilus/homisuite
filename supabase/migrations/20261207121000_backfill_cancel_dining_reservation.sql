-- Backfill: cancel_dining_reservation exists live in production but has no
-- migration file anywhere in this repo -- the same class of drift as
-- sync-pms-stays/create-staff-account found earlier (code deployed directly
-- against the live project, never captured as a migration). Discovered here
-- while building Experiences' own guest-booking RPCs, which use this
-- function as their template.
--
-- CREATE OR REPLACE below reproduces the live function's body exactly (byte
-- for byte, confirmed via pg_get_functiondef against the live project), so
-- this is a no-op against production. The one real change is the grant:
-- live, `authenticated` also had EXECUTE on this function, unlike every
-- other guest RPC in this module (create_dining_reservation_request,
-- list_my_dining_reservations), which are anon-only. Nothing in apps/web
-- ever calls this RPC -- staff cancels through the ordinary RLS-backed
-- UPDATE path (updateReservation in apps/web's dining api.ts), not this
-- guest-only bridge -- so tightening it to match the rest of the module's
-- own posture is safe.
begin;

create or replace function cancel_dining_reservation(
  p_token text,
  p_reservation_id uuid
) returns restaurant_reservation_requests
language plpgsql security definer set search_path = public as $$
declare
  v_stay stays%rowtype;
  v_request restaurant_reservation_requests%rowtype;
begin
  v_stay := guest_stay_from_token(p_token);
  if v_stay.id is null then
    raise exception 'invalid_session' using errcode = '28000';
  end if;

  update restaurant_reservation_requests
    set confirmation_status = 'cancelled'
    where id = p_reservation_id
      and stay_id = v_stay.id
      and confirmation_status not in ('cancelled', 'declined')
      and reservation_date >= current_date
    returning * into v_request;

  if v_request.id is null then
    raise exception 'reservation_not_cancellable' using errcode = '22023';
  end if;

  return v_request;
end;
$$;

revoke all on function cancel_dining_reservation(text, uuid) from public, authenticated;
grant execute on function cancel_dining_reservation(text, uuid) to anon;

commit;
