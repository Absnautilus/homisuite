import type { SupabaseClient } from '@supabase/supabase-js'

export type PmsMode = 'manual' | 'opera'

export interface PmsIntegrationStatus {
  property_id: string
  mode: PmsMode
  ohip_hotel_code: string | null
  ohip_enterprise_id: string | null
  ohip_gateway_url: string | null
  has_credentials: boolean
  last_sync_at: string | null
  last_sync_status: 'success' | 'error' | null
  last_sync_error: string | null
}

export interface SavePmsIntegrationInput {
  mode: PmsMode
  ohipHotelCode: string
  ohipEnterpriseId: string
  ohipGatewayUrl: string
  ohipClientId: string | null
  ohipClientSecret: string | null
  ohipAppKey: string | null
}

export interface PmsSyncResult {
  ok: boolean
  created?: number
  updated?: number
  error?: string
}

// Core-native: authorized on core.property.manage and keyed by the Core
// property id, unlike the legacy get_pms_integration_status/
// save_pms_integration (Housekeeping's own RPCs, gated on
// guest_requests.pms.manage + an active staff_profiles row) that
// modules/housekeeping's PmsIntegrationPage still calls. These need no
// Housekeeping entitlement at all -- see
// docs/architecture/hotel-core-pms-ownership.md ("step 2").
export async function loadPmsIntegrationStatus(client: SupabaseClient, propertyId: string): Promise<PmsIntegrationStatus> {
  const { data, error } = await client.rpc('core_get_pms_integration_status', { p_property_id: propertyId })
  if (error) throw error
  const row = data?.[0]
  if (!row) throw new Error('missing_status')
  return row as PmsIntegrationStatus
}

export async function savePmsIntegrationConfig(client: SupabaseClient, propertyId: string, input: SavePmsIntegrationInput): Promise<void> {
  const { error } = await client.rpc('core_save_pms_integration', {
    p_property_id: propertyId,
    p_mode: input.mode,
    p_ohip_hotel_code: input.ohipHotelCode || null,
    p_ohip_enterprise_id: input.ohipEnterpriseId || null,
    p_ohip_gateway_url: input.ohipGatewayUrl || null,
    p_ohip_client_id: input.ohipClientId,
    p_ohip_client_secret: input.ohipClientSecret,
    p_ohip_app_key: input.ohipAppKey,
  })
  if (error) throw error
}

// Still keyed by the legacy hotel id -- sync-pms-stays' own contract,
// shared with the Housekeeping tab during its compatibility window. The
// edge function itself now also accepts core.property.manage (not just
// guest_requests.pms.manage), so this works for a Core-only caller with
// no Housekeeping staff_profiles row at all.
export async function triggerPmsSync(client: SupabaseClient, hotelId: string): Promise<PmsSyncResult> {
  const { data, error } = await client.functions.invoke('sync-pms-stays', { body: { hotelId } })
  if (error) throw error
  return data as PmsSyncResult
}
