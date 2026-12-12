# End-to-end (browser) tests

Both `apps/web` and `apps/partner` have their own Playwright suite
(`apps/web/e2e/smoke.spec.ts`, `apps/partner/e2e/smoke.spec.ts`). CI runs both
against the same disposable Supabase stack created by the database job, after
the complete migration, seed and pgTAP run. The shared fixture script
(`scripts/e2e/provision-fixtures.mjs`) creates only fictitious `@example.test`
users and deterministic local rows; it never accepts or uses a hosted-project
reference.

## Test 1: login form renders (no backend needed)

Only needs the dev server up and *some* value for `VITE_SUPABASE_URL` /
`VITE_SUPABASE_ANON_KEY` in the app's own `.env.local` — constructing the
Supabase client doesn't make a network call, so a placeholder is enough
(same assumption `packages/core-sdk/src/client.test.ts` already makes).

```bash
cd apps/web      # or apps/partner
npm run test:e2e -- -g "shows the login form"
```

## Authenticated suite (needs a local Supabase stack)

1. `supabase start` (from the repository root)
2. Get the local URL, anon key and service-role key from `supabase status -o json`.
3. Provision the deterministic fixtures (idempotent, safe to re-run):
   ```bash
   SUPABASE_URL=http://127.0.0.1:54321 \
   SUPABASE_SERVICE_ROLE_KEY=<paste> \
   node scripts/e2e/provision-fixtures.mjs
   ```
   This creates an organization admin, a property-scoped receptionist with a
   deterministic job title, a mapped Housekeeping hotel, one room and one
   active stay, plus one `restaurant`-kind service partner (with its own
   restaurant and one pending reservation) for `apps/partner`'s own suite.
4. Point the app's own `.env.local` at the same local stack (`supabase status`
   again for the URL and anon key):
   ```
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_ANON_KEY=<paste>
   ```
5. Run the suite:
   ```bash
   cd apps/web      # or apps/partner
   npm run test:e2e
   ```

`apps/web`'s suite covers signed-out rendering, authenticated login/logout,
property switching, Team administrator and read-only behavior, Housekeeping
capability navigation with a real stay, category/item creation and cascade
removal in Gestione, and authenticated unknown-route fallback.

`apps/partner`'s suite covers signed-out rendering and a restaurant partner
logging in, confirming a pending reservation, and logging out. It only
exercises the `'restaurant'` kind (`ReservationsPanel`) — `partner_respond_to_transfer`
and the rest of the `'taxi_company'` path already have their own pgTAP
coverage (`supabase/tests/105_transfers_taxi_company_partner.test.sql`).

CI is the authoritative full run because `ubuntu-latest` provides Docker.
Developer machines without Docker can still run each suite's signed-out test.
