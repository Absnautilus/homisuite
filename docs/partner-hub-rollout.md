# Partner Hub rollout

Use the migration history of the destination project. Compare both version and name before deploying. Homisuite already recorded restaurant_reservation_attendance as 20261123161217 and recorded experience_quotes and partner_services under later timestamps. Do not replay these definitions on that database. Apply the five subsequent Hub changes in order (profile drafts, fleet, scoped grants, team and directory, statements) before deploying the client.

## First manager

Every active account retains operational access. The accounts capability additionally allows reading the statement and recording an external settlement. A manager can also publish and withdraw a profile and grant capabilities to other active members of the same company. Staff continue to invite and suspend users. Suspension clears additional privileges.

After verifying the partner and the nominated individual, an authorized database administrator can bootstrap the first manager using the following parameterized query. Match all three identifiers against the verified nomination. Expect exactly one returned row. A zero-row result means the nomination does not match an active account or the company already has a manager.

```sql
insert into public.partner_capabilities(member_id,partner_id,account_id,capability)
select id,service_partner_id,auth_user_id,'manager'
from public.service_partner_users u
where u.active and u.id=$1 and u.service_partner_id=$2 and u.auth_user_id=$3
and not exists (select from public.partner_capabilities c
                where c.partner_id=u.service_partner_id and c.capability='manager')
on conflict(member_id) do update set capability='manager'
where partner_capabilities.partner_id=excluded.partner_id
and partner_capabilities.account_id=excluded.account_id
returning member_id;
```

## Verification

- Use two independent test companies. Confirm that bookings, fleet, team, statement and private drafts remain isolated.
- Publish a synthetic listing, check /catalogo in a signed-out browser, change the draft, then withdraw the listing. Only the approved snapshot should appear.
- Check that an operator cannot publish or record receipts. Rates are current estimates until a receipt is recorded. Restaurant percentage agreements without a recorded bill are excluded from totals. The ledger records payments already made outside Homisuite. No funds move.
- For a transfer, verify passenger capacity and simultaneous bookings. Conflict checks cover identical start times and trips currently running. Future time intervals cannot be guaranteed without durations for every trip.
