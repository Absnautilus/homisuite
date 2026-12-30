# Shared PMS/OHIP ownership in Hotel Core

## Current state (verified in repository)

- `public.pms_integrations` is keyed by legacy `hotels.id` and stores mode, OHIP gateway/hotel code and write-only credentials. Browser reads are intentionally restricted to `get_pms_integration_status`; writes go through `save_pms_integration`. No direct authenticated RLS access is granted.
- The legacy Housekeeping admin page `modules/housekeeping/src/staff/admin/pms-integration-page.tsx` owns the UI and calls the legacy RPCs through `admin-api.ts`.
- OHIP synchronization is triggered by `triggerPmsSync` and the `sync-pms-stays` edge function. It must remain server-side. Moving the UI alone is **not** a migration of PMS ownership.
- Hotel Core already maps Core property IDs to legacy hotel IDs through `core_hotel_id_for_property`, but that bridge currently covers room/stay administration, not PMS configuration permissions.

## Target architecture

1. Core property owns a single PMS connection and sync status; use `property_id` as the canonical scope. Keep legacy hotel ID as a compatibility mapping until all consumers migrate.
2. Core-owned server RPCs/edge endpoints enforce `core.property.manage` (or a dedicated `core.integrations.manage`) on the selected property; do **not** use Housekeeping role or a client-supplied hotel ID as the authorization source.
3. Store OHIP secrets server-side, write-only and encrypted/managed with appropriate key handling; never return or log secrets. No direct browser table access. Validate gateway URL against approved Oracle endpoints and prevent arbitrary outbound requests.
4. Shared sync service owns OHIP polling, pagination, idempotent reservation upsert, room mapping, cancellation/checkout reconciliation, error logs, retry/backoff and last successful cursor. Define source precedence to prevent manual edits being overwritten silently.
5. Housekeeping, Dining, Guest Requests and other modules consume Core room/stay read APIs and sync state, not Housekeeping's `admin-api` or PMS UI.
6. Migrate existing `pms_integrations` rows and preserve credentials without returning them to the browser. Verify tenant isolation, permission matrices, reconnect, rollback and test mode before switching the canonical source.
7. Only after parity and migration, replace Housekeeping's PMS tab with a link to Core Integrations and retire legacy RPCs with an explicit compatibility window.

## Release gates

- Property manager can configure and test a connection; receptionist cannot read or modify credentials; Platform Admin operational view stays read-only.
- Existing OHIP-connected properties continue syncing across the transition with no duplicate stays, dropped cancellations or credential loss.
- End-to-end tests cover manual/Opera modes, malformed report, overlapping stays, revoked permissions, stale sync, cross-property isolation and error recovery.
- Do not ship a Core PMS settings form backed by legacy Housekeeping role checks: it would appear centralized while remaining coupled to Housekeeping.

## Status (2026-12-14)

- Production has **no** `pms_integrations` rows, so there are no stored credentials to migrate and no live OHIP sync to keep running across the transition. Gate 2 above is vacuous today. It becomes real as soon as a property connects OHIP through the legacy tab, so the switch-over should not wait long.
- **Step 1 (backend): done in `20261214160000_core_pms_integration_rpcs`.** `core_get_pms_integration_status(property_id)` and `core_save_pms_integration(property_id, ...)` authorize on `core.property.manage` (property_admin, organization_admin), need no Housekeeping profile or entitlement, refuse gateway URLs outside `https://*.oraclecloud.com`, and audit every save without credentials. Storage is unchanged (`pms_integrations` keyed by the legacy hotel id through `legacy_property_mapping`), so `sync-pms-stays` works as is. pgTAP: `112_core_pms_integration_rpcs`.
- **Step 2 (frontend): done.** The Platform "Integrazioni" sidebar entry (`apps/web/src/pages/IntegrationsPage.tsx`, gated on `core.property.manage`) reads/writes through the new RPCs. The Housekeeping PMS tab (`CorePmsPage.tsx`) now just links to it instead of hosting the form; `modules/housekeeping`'s own `PmsIntegrationPage` component and the legacy `get_pms_integration_status`/`save_pms_integration` RPCs are untouched during this compatibility window. `sync-pms-stays` (the edge function the sync button calls) was also widened to authorize on `core.property.manage` in addition to `guest_requests.pms.manage`, and no longer requires a `staff_profiles` row at all -- otherwise a property_admin with guest_requests disabled, or never provisioned for Housekeeping, could configure PMS from the new page but never actually sync. Live-verified against production: a Core-only property_admin (no staff_profiles row) could reach the page, save Opera-mode credentials through `core_save_pms_integration`, and trigger a sync that correctly authorized, reached the (fake test) OHIP gateway, and recorded/surfaced the resulting error -- the full round trip the release gate below asks for, short of a real OHIP tenant.
- **Still open:** moving credentials out of plain table columns (Supabase Vault or equivalent), the sync trigger's own `hotelId`-keyed body contract (still legacy-shaped, just no longer legacy-*gated*), and the release-gate E2E suite.
- The previous PR (#235) bundled a Core settings form on the legacy RPCs, which this plan's last release gate rules out. It was closed without merging. This file restores its architecture section.
