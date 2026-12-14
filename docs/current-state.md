# Homisuite — current state

Last updated: 2026-12-14.

This file is the short authoritative snapshot of the platform. Historical phase documents (Fase 2 and later) describe the migration as it evolved and can contain statements that are no longer true; when they conflict with this file, this file wins.

## Production

One shared Supabase project (`Homisuite`) is the operational backend for every module. Three apps are deployed on Vercel from this monorepo, plus the landing page from its own repository:

- `apps/web` (`homisuite-main`): the staff shell — auth, property switcher, Home, Team, Settings, Hotel Core pages, and the mount point for every staff module.
- `apps/guest` (`homisuite-guest`): the guest app, one entry point for all guest-facing modules.
- `apps/partner` (`homisuite-partner`): Partner Hub for external service partners (restaurants, taxi companies).

Palazzo Veneziano runs on this backend in production. The legacy Housekeeping Supabase project is frozen and kept only as a safety net.

## Modules

All modules are registered in `modules` with lifecycle `testing` and are entitled per property through `property_modules`:

| Module | Slug | Guest-facing | Staff UI | Notes |
|---|---|---|---|---|
| Housekeeping / requests | `guest_requests` | yes | `modules/housekeeping` | First module migrated (Fase 2). |
| Turni | `shifts` | no | `modules/shifts` | Property-scoped schema, request/approval workflows. |
| Ristorazione | `dining` | yes | `apps/web/src/modules/dining` | Partner restaurants respond through Partner Hub. |
| Esperienze | `experiences` | yes | `apps/web/src/modules/experiences` | |
| Specials | `specials` | yes | `apps/web/src/modules/specials` | Orders with schedule and booking. |
| Transfer | `transfers` | yes | `apps/web/src/modules/transfers` | Fase 5 complete (see below). |
| Smart Inbox | `smart_inbox` | yes | `apps/web/src/modules/smart-inbox` | Outlook, Gmail, WhatsApp; AI drafts. See `smart-inbox.md`. |

### Transfer

Transfer is fully integrated into the shared platform (Fase 5, steps 1–4): route catalog, guest request and hotel review; the taxi-company side through Partner Hub; driver assignment, trip status and guest tracking; the staff admin UI. Later additions: per-route baggage surcharge and commission, staff-created requests, request detail/edit/cancel, and full editing of confirmed transfers. All of its migrations are applied in production.

The standalone Transfer app that predates the integration (its own Supabase project `Transfer` and Vercel project `transfer`, Prisma-based) is retired. It held only test data, and nothing in this repository depends on it.

## Hotel Core: rooms and stays

`rooms` and `stays` are Hotel Core resources (`hotel-core-rooms-stays.md`). Fase 1 is done: granular capabilities (`core.rooms.*`, `core.stays.*`), permission-aware Core pages that use the property timezone, Housekeeping redirects to the Core pages, and retirement of the interim RLS policies.

**Not done yet: PMS/OHIP ownership.** `pms_integrations` is still keyed by the legacy `hotels.id`, and the configuration UI still lives in Housekeeping (`pms-integration-page.tsx`). `sync-pms-stays` is version-controlled and deployed. The target architecture was drafted in PR #235 (`docs/architecture/hotel-core-pms-ownership.md`), but that PR was closed without merging, so the plan is not on `main`.

A PMS Light module, for properties with no PMS of their own, is in the backlog (#241) and depends on that ownership work.

## Authorization

Core authorization is memberships → roles → role_permissions → permissions, with module entitlement checked separately through `property_modules` and per-member module access through `membership_module_access`. `staff_profiles.role` is not an authorization source. Legacy helpers (`current_staff_hotel()`, `current_staff_role()`, `current_staff_is_master()`) are compatibility surfaces derived from Core.

The Platform Admin console (`/admin`) has read-only operational access to properties, "Visualizza come" impersonation with audit, and MFA-gated module lifecycle writes.

Hidden UI is never the security boundary: database RLS remains the enforcement layer.

## Source-of-truth rules

- Shared Supabase migration history: this repository's `supabase/migrations/`.
- Housekeeping's old `supabase/migrations/`: frozen legacy history; do not add shared-production migrations there.
- Module-specific operational data and business logic stay owned by the module; rooms, stays and guest identity belong to Hotel Core.
- Project rules for UI components, undo, realtime and save buttons: `CLAUDE.md`.
- Production database mutations and deployments are explicit operations, separate from merging code. A merge alone is never a production deploy.
