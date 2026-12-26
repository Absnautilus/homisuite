-- Guest lifecycle step 3 (docs/guest-lifecycle.md): "At departure_date: [the
-- reservation] moves on its own to checked_out ... the single highest-value
-- fix for the manual-entry hotel today (currently nothing closes a stay
-- automatically)." The reservation -> stay transition itself (check-in,
-- manual check-out) lives client-side in CoreReservationsPage, the same way
-- CoreStaysPage already manages stays; this is just the automatic half.
--
-- Closes ANY active stay whose check_out_at has passed, not only ones
-- linked to a reservation -- a stay entered directly via CoreStaysPage's own
-- manual form (no reservation at all) has exactly the same "nothing closes
-- it automatically" gap today, and check_out_at is already the one precise,
-- timezone-correct instant to compare against on every source (reservation
-- check-in, CoreStaysPage's own form, OPERA/file/email import). The room
-- PIN itself already stops at check_out_at regardless (guest_login's
-- `now() < s.check_out_at`, 20260827120900) -- this closes the record, it
-- doesn't newly revoke access.
begin;

create or replace function public.auto_close_departed_stays() returns void
language plpgsql security definer set search_path = public as $$
begin
  update stays
  set status = 'closed'
  where status = 'active'
    and check_out_at <= now();

  update reservations
  set status = 'checked_out'
  where status = 'checked_in'
    and stay_id is not null
    and stay_id in (select id from stays where status = 'closed');
end;
$$;

revoke all on function public.auto_close_departed_stays() from public, anon, authenticated;

select cron.schedule('auto-close-departed-stays', '*/15 * * * *', $$select public.auto_close_departed_stays();$$);

commit;
