import type { CommercialAgreement, CommissionBasis, CommissionType } from '../dining/types'

// Mirrors apps/partner's own local types.ts (SelfRegisterableKind etc) --
// kept here rather than imported from there since apps/web and apps/partner
// don't share code, same reasoning as apps/partner's own types.ts header.
export type SelfRegisterableKind = 'taxi_company' | 'restaurant' | 'experience_operator'

export interface PartnerDirectoryResult {
  id: string
  name: string
  kind: SelfRegisterableKind
}

export type HotelPartnerRequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled'
export type HotelPartnerRequestInitiator = 'hotel' | 'partner'

export interface HotelPartnerRequest {
  id: string
  servicePartnerId: string
  partnerName: string
  partnerKind: SelfRegisterableKind
  initiatedBy: HotelPartnerRequestInitiator
  status: HotelPartnerRequestStatus
  message: string | null
  createdAt: string
  respondedAt: string | null
}

export type NegotiationStatus = 'proposed' | 'agreed'

export interface HotelPartnerTerms {
  servicePartnerId: string
  partnerName: string
  partnerKind: SelfRegisterableKind
  commercialAgreement: CommercialAgreement
  commissionRate: number | null
  commissionType: CommissionType
  commissionBasis: CommissionBasis
  bookingNotes: string | null
  negotiationStatus: NegotiationStatus
  proposedBy: 'hotel' | 'partner' | null
}
