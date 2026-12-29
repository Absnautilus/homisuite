import type { CSSProperties, ReactNode } from 'react'
import { SlideOver } from '../dining/SlideOver'
import { PartnerAccountManagement } from './PartnerAccountManagement'
import { PartnerNegotiationSection } from './PartnerNegotiationSection'
import type { SelfRegisterableKind } from './types'

const SECTION_TITLE_STYLE: CSSProperties = { color: 'var(--ink-2)', fontSize: 11, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', margin: '0 0 10px' }

interface PartnerOperatorSlideOverProps {
  open: boolean
  onClose: () => void
  hotelId: string
  kind: SelfRegisterableKind
  servicePartnerId: string
  partnerName: string
  canManage: boolean
  // Transfer's own existing direct-write commission form (saveTaxiCompanyTerms,
  // unilateral and instant) has no equivalent for restaurant/experience_operator
  // -- their commercial fields live on the specific restaurant/experience's own
  // management slide-over instead, scoped per listing rather than per hotel-
  // partner pair. Rendered above the negotiation section when the caller has
  // one; omitted otherwise, so this stays one generic slide-over for all three
  // kinds rather than three near-identical copies.
  directTermsForm?: ReactNode
}

// One operator's whole "scheda" -- who can log in, the commercial terms
// (direct or negotiated), in one place reached by clicking that operator's
// row, instead of three separate flat lists a hotel had to cross-reference
// by name (the shape HotelPartnerConnections started with).
export function PartnerOperatorSlideOver({ open, onClose, hotelId, kind, servicePartnerId, partnerName, canManage, directTermsForm }: PartnerOperatorSlideOverProps) {
  return (
    <SlideOver open={open} onClose={onClose} title={partnerName} description="Account, condizioni commerciali e negoziazione per questo operatore.">
      <div style={{ display: 'grid', gap: 24 }}>
        {directTermsForm ? (
          <section>
            <h3 style={SECTION_TITLE_STYLE}>Condizioni commerciali</h3>
            {directTermsForm}
          </section>
        ) : null}

        <section>
          <h3 style={SECTION_TITLE_STYLE}>Negoziazione condizioni</h3>
          <PartnerNegotiationSection hotelId={hotelId} kind={kind} servicePartnerId={servicePartnerId} />
        </section>

        <section>
          <h3 style={SECTION_TITLE_STYLE}>Account partner</h3>
          <PartnerAccountManagement servicePartnerId={servicePartnerId} canManage={canManage} />
        </section>
      </div>
    </SlideOver>
  )
}
