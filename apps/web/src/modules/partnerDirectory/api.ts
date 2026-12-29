import type { SupabaseClient } from '@supabase/supabase-js'
import type { CommercialAgreement, CommissionBasis, CommissionType } from '../dining/types'
import type { HotelPartnerRequest, HotelPartnerTerms, PartnerDirectoryResult, SelfRegisterableKind } from './types'

// Untyped SupabaseClient, same escape hatch every other module's own api.ts
// uses for tables/RPCs the shared Database type doesn't know about.

// search_partner_directory re-checks both the manage-permission gate and
// the partner_directory module-enabled gate itself -- a caller with neither
// just gets the RPC's own exception, same as every other write-gated RPC in
// this codebase.
export async function searchPartnerDirectory(client: SupabaseClient, hotelId: string, kind: SelfRegisterableKind, query: string): Promise<PartnerDirectoryResult[]> {
  const { data, error } = await client.rpc('search_partner_directory', {
    p_hotel_id: hotelId,
    p_query: query.trim() || null,
    p_kind: kind,
  })
  if (error) throw error
  return (data ?? []) as PartnerDirectoryResult[]
}

// Direct insert (not an RPC): service_partner_hotel_requests_hotel_insert
// itself re-checks manage permission + the module gate, same as the search
// RPC above -- see that policy's own comment for why.
export async function createHotelPartnerRequest(client: SupabaseClient, hotelId: string, servicePartnerId: string, message: string | null): Promise<void> {
  const { data: userData, error: userError } = await client.auth.getUser()
  if (userError) throw userError
  const createdBy = userData.user?.id
  if (!createdBy) throw new Error('Non autenticato.')
  const { error } = await client.from('service_partner_hotel_requests').insert({
    hotel_id: hotelId,
    service_partner_id: servicePartnerId,
    initiated_by: 'hotel',
    message,
    created_by: createdBy,
  })
  if (error) throw error
}

export async function listHotelPartnerRequests(client: SupabaseClient, hotelId: string, kind: SelfRegisterableKind): Promise<HotelPartnerRequest[]> {
  const { data, error } = await client
    .from('service_partner_hotel_requests')
    .select('id, service_partner_id, initiated_by, status, message, created_at, responded_at, service_partners!inner(name, kind)')
    .eq('hotel_id', hotelId)
    .eq('service_partners.kind', kind)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data as unknown as Array<{
    id: string
    service_partner_id: string
    initiated_by: 'hotel' | 'partner'
    status: HotelPartnerRequest['status']
    message: string | null
    created_at: string
    responded_at: string | null
    service_partners: { name: string; kind: SelfRegisterableKind }
  }>).map((row) => ({
    id: row.id,
    servicePartnerId: row.service_partner_id,
    partnerName: row.service_partners.name,
    partnerKind: row.service_partners.kind,
    initiatedBy: row.initiated_by,
    status: row.status,
    message: row.message,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
  }))
}

export async function respondToHotelPartnerRequest(client: SupabaseClient, requestId: string, accept: boolean): Promise<void> {
  const { error } = await client.rpc('respond_to_partner_hotel_request', { p_request_id: requestId, p_accept: accept })
  if (error) throw error
}

export async function listHotelPartnerTerms(client: SupabaseClient, hotelId: string, kind: SelfRegisterableKind): Promise<HotelPartnerTerms[]> {
  const { data, error } = await client
    .from('service_partner_terms')
    .select('service_partner_id, commercial_agreement, commission_rate, commission_type, commission_basis, booking_notes, negotiation_status, proposed_by, service_partners!inner(name, kind)')
    .eq('hotel_id', hotelId)
    .eq('service_partners.kind', kind)
  if (error) throw error
  return (data as unknown as Array<{
    service_partner_id: string
    commercial_agreement: CommercialAgreement
    commission_rate: number | null
    commission_type: CommissionType
    commission_basis: CommissionBasis
    booking_notes: string | null
    negotiation_status: HotelPartnerTerms['negotiationStatus']
    proposed_by: HotelPartnerTerms['proposedBy']
    service_partners: { name: string; kind: SelfRegisterableKind }
  }>)
    .map((row) => ({
      servicePartnerId: row.service_partner_id,
      partnerName: row.service_partners.name,
      partnerKind: row.service_partners.kind,
      commercialAgreement: row.commercial_agreement,
      commissionRate: row.commission_rate,
      commissionType: row.commission_type,
      commissionBasis: row.commission_basis,
      bookingNotes: row.booking_notes,
      negotiationStatus: row.negotiation_status,
      proposedBy: row.proposed_by,
    }))
    .sort((a, b) => a.partnerName.localeCompare(b.partnerName))
}

export interface ProposeTermsInput {
  commercialAgreement: CommercialAgreement
  commissionRate: number | null
  commissionType: CommissionType
  commissionBasis: CommissionBasis
  bookingNotes: string | null
}

export async function proposeHotelPartnerTerms(client: SupabaseClient, hotelId: string, servicePartnerId: string, input: ProposeTermsInput): Promise<void> {
  const { error } = await client.rpc('propose_partner_terms', {
    p_hotel_id: hotelId,
    p_service_partner_id: servicePartnerId,
    p_commercial_agreement: input.commercialAgreement,
    p_commission_rate: input.commissionRate,
    p_commission_type: input.commissionType,
    p_commission_basis: input.commissionBasis,
    p_booking_notes: input.bookingNotes,
  })
  if (error) throw error
}

export async function acceptHotelPartnerTerms(client: SupabaseClient, hotelId: string, servicePartnerId: string): Promise<void> {
  const { error } = await client.rpc('accept_partner_terms', { p_hotel_id: hotelId, p_service_partner_id: servicePartnerId })
  if (error) throw error
}
