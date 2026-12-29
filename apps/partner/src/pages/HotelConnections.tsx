import { useState } from 'react'
import { Button } from '@homisuite/ui'
import {
  acceptTerms,
  createHotelRequest,
  proposeTerms,
  respondToHotelRequest,
  searchHotelDirectory,
} from '../api'
import {
  COMMERCIAL_AGREEMENT_LABELS,
  COMMISSION_BASIS_LABELS,
  COMMISSION_TYPE_LABELS,
  type CommercialAgreement,
  type CommissionBasis,
  type CommissionType,
  type HotelDirectoryResult,
  type PartnerHotelRequest,
  type PartnerTerms,
} from '../types'

// The paid search ("Vetrina Partner") plus the two things that only make
// sense once some relationship with a hotel exists: pending connection
// requests (either direction) to act on, and the commission/partnership
// terms for each hotel already connected -- now visible and proposable
// from this side too, not just set unilaterally by the hotel as before.
export function HotelConnections({
  servicePartnerId,
  directoryAccess,
  hotelRequests,
  terms,
  reload,
}: {
  servicePartnerId: string
  directoryAccess: boolean
  hotelRequests: PartnerHotelRequest[]
  terms: PartnerTerms[]
  reload: () => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<HotelDirectoryResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [invitingId, setInvitingId] = useState<string | null>(null)
  const [respondingId, setRespondingId] = useState<string | null>(null)
  const [editingHotelId, setEditingHotelId] = useState<string | null>(null)

  async function onSearch() {
    setSearching(true)
    setSearchError(null)
    try {
      setResults(await searchHotelDirectory(query))
    } catch {
      setSearchError('Ricerca non riuscita. Riprova tra poco.')
    } finally {
      setSearching(false)
    }
  }

  async function onInvite(hotelId: string) {
    setInvitingId(hotelId)
    try {
      await createHotelRequest(servicePartnerId, hotelId, null)
      setResults((current) => current?.filter((h) => h.id !== hotelId) ?? null)
      await reload()
    } catch {
      setSearchError("Invio della richiesta non riuscito. L'hotel potrebbe averti già invitato nel frattempo.")
    } finally {
      setInvitingId(null)
    }
  }

  async function onRespond(requestId: string, accept: boolean) {
    setRespondingId(requestId)
    try {
      await respondToHotelRequest(requestId, accept)
      await reload()
    } finally {
      setRespondingId(null)
    }
  }

  const pending = hotelRequests.filter((r) => r.status === 'pending')
  const incoming = pending.filter((r) => r.initiatedBy === 'hotel')
  const outgoing = pending.filter((r) => r.initiatedBy === 'partner')
  // Accepted connections with no terms row yet -- the normal case outside
  // taxi_company (see respond_to_partner_hotel_request's own comment: it
  // doesn't auto-create one for restaurants/experiences), and otherwise
  // the one case neither side has any way to start negotiating from,
  // since the form below only ever rendered for an *existing* row.
  const acceptedWithoutTerms = hotelRequests.filter((r) => r.status === 'accepted' && !terms.some((t) => t.hotelId === r.hotelId))

  return (
    <>
      <section className="partner-card">
        <h2>Cerca un hotel</h2>
        {directoryAccess ? (
          <>
            <div className="directory-search">
              <input
                type="search"
                placeholder="Nome dell'hotel"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && void onSearch()}
              />
              <Button variant="secondary" disabled={searching} onClick={() => void onSearch()}>
                {searching ? 'Cerco…' : 'Cerca'}
              </Button>
            </div>
            {searchError ? <p className="login-error">{searchError}</p> : null}
            {results && results.length === 0 ? <p className="muted">Nessun hotel trovato.</p> : null}
            {results?.map((hotel) => (
              <div className="hub-agreement" key={hotel.id}>
                <span>{hotel.name}</span>
                <Button size="sm" disabled={invitingId === hotel.id} onClick={() => void onInvite(hotel.id)}>
                  {invitingId === hotel.id ? 'Invio…' : 'Invita'}
                </Button>
              </div>
            ))}
          </>
        ) : (
          <p className="muted">
            La ricerca hotel è una funzione a pagamento, non ancora attiva per questo account. Chi ti ha invitato può comunque già collegarti, e tu rispondere qui sotto.
          </p>
        )}
      </section>

      {incoming.length > 0 && (
        <section className="partner-card">
          <h2>Inviti ricevuti</h2>
          {incoming.map((request) => (
            <div className="hub-agreement" key={request.id}>
              <span>{request.hotelName}</span>
              <span className="directory-actions">
                <Button size="sm" variant="secondary" disabled={respondingId === request.id} onClick={() => void onRespond(request.id, false)}>
                  Rifiuta
                </Button>
                <Button size="sm" disabled={respondingId === request.id} onClick={() => void onRespond(request.id, true)}>
                  {respondingId === request.id ? '…' : 'Accetta'}
                </Button>
              </span>
            </div>
          ))}
        </section>
      )}

      {outgoing.length > 0 && (
        <section className="partner-card">
          <h2>Richieste inviate</h2>
          {outgoing.map((request) => (
            <div className="hub-agreement" key={request.id}>
              <span>{request.hotelName}</span>
              <small className="muted">In attesa di risposta</small>
            </div>
          ))}
        </section>
      )}

      {(terms.length > 0 || acceptedWithoutTerms.length > 0) && (
        <section className="partner-card">
          <h2>Condizioni commerciali</h2>
          {acceptedWithoutTerms.map((request) => (
            <NewTermsRow
              key={request.hotelId}
              hotelId={request.hotelId}
              hotelName={request.hotelName}
              servicePartnerId={servicePartnerId}
              editing={editingHotelId === request.hotelId}
              onEdit={() => setEditingHotelId(request.hotelId)}
              onCancelEdit={() => setEditingHotelId(null)}
              onSaved={async () => {
                setEditingHotelId(null)
                await reload()
              }}
            />
          ))}
          {terms.map((term) => (
            <TermsRow
              key={term.hotelId}
              term={term}
              servicePartnerId={servicePartnerId}
              editing={editingHotelId === term.hotelId}
              onEdit={() => setEditingHotelId(term.hotelId)}
              onCancelEdit={() => setEditingHotelId(null)}
              onSaved={async () => {
                setEditingHotelId(null)
                await reload()
              }}
            />
          ))}
        </section>
      )}
    </>
  )
}

function TermsRow({
  term, servicePartnerId, editing, onEdit, onCancelEdit, onSaved,
}: {
  term: PartnerTerms
  servicePartnerId: string
  editing: boolean
  onEdit: () => void
  onCancelEdit: () => void
  onSaved: () => Promise<void>
}) {
  const [agreement, setAgreement] = useState<CommercialAgreement>(term.commercialAgreement)
  const [rate, setRate] = useState(term.commissionRate != null ? String(term.commissionRate) : '')
  const [type, setType] = useState<CommissionType>(term.commissionType)
  const [basis, setBasis] = useState<CommissionBasis>(term.commissionBasis)
  const [saving, setSaving] = useState(false)
  const [acceptSaving, setAcceptSaving] = useState(false)

  const awaitingMe = term.negotiationStatus === 'proposed' && term.proposedBy === 'hotel'
  const awaitingHotel = term.negotiationStatus === 'proposed' && term.proposedBy === 'partner'

  async function onPropose() {
    setSaving(true)
    try {
      await proposeTerms(servicePartnerId, term.hotelId, {
        commercialAgreement: agreement,
        commissionRate: rate.trim() ? Number(rate) : null,
        commissionType: type,
        commissionBasis: basis,
        bookingNotes: term.bookingNotes,
      })
      await onSaved()
    } finally {
      setSaving(false)
    }
  }

  async function onAccept() {
    setAcceptSaving(true)
    try {
      await acceptTerms(servicePartnerId, term.hotelId)
      await onSaved()
    } finally {
      setAcceptSaving(false)
    }
  }

  if (editing) {
    return (
      <div className="hub-agreement hub-agreement-editing">
        <strong>{term.hotelName}</strong>
        <div className="terms-form">
          <select value={agreement} onChange={(event) => setAgreement(event.target.value as CommercialAgreement)}>
            {Object.entries(COMMERCIAL_AGREEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {agreement === 'partner_commission' ? (
            <>
              <input type="number" min={0} step="0.01" placeholder="Valore" value={rate} onChange={(event) => setRate(event.target.value)} />
              <select value={type} onChange={(event) => setType(event.target.value as CommissionType)}>
                {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select value={basis} onChange={(event) => setBasis(event.target.value as CommissionBasis)}>
                {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </>
          ) : null}
          <span className="directory-actions">
            <Button size="sm" variant="secondary" onClick={onCancelEdit}>Annulla</Button>
            <Button size="sm" disabled={saving} onClick={() => void onPropose()}>{saving ? 'Invio…' : 'Proponi'}</Button>
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="hub-agreement">
      <span>
        {term.hotelName}
        {awaitingMe ? <small className="terms-pending">Nuova proposta dall'hotel</small> : null}
        {awaitingHotel ? <small className="muted">In attesa che l'hotel risponda</small> : null}
      </span>
      <span className="directory-actions">
        <strong>
          {term.commercialAgreement !== 'partner_commission'
            ? COMMERCIAL_AGREEMENT_LABELS[term.commercialAgreement]
            : term.commissionRate == null
              ? 'Valore non indicato'
              : `${term.commissionRate}${term.commissionType === 'percentage' ? '%' : ' €'} ${COMMISSION_BASIS_LABELS[term.commissionBasis].toLowerCase()}`}
        </strong>
        {awaitingMe ? (
          <Button size="sm" disabled={acceptSaving} onClick={() => void onAccept()}>{acceptSaving ? '…' : 'Accetta'}</Button>
        ) : null}
        <Button size="sm" variant="secondary" onClick={onEdit}>{awaitingMe ? 'Proponi altro' : 'Proponi modifica'}</Button>
      </span>
    </div>
  )
}

// The same proposal form as TermsRow, for an accepted connection that has
// no service_partner_terms row at all yet (restaurants/experiences don't
// get one automatically on acceptance -- see the migration's own
// comment). propose_partner_terms upserts, so this is otherwise the exact
// same call; only the empty starting values and the "nothing agreed yet"
// copy differ from editing an existing row.
function NewTermsRow({
  hotelId, hotelName, servicePartnerId, editing, onEdit, onCancelEdit, onSaved,
}: {
  hotelId: string
  hotelName: string
  servicePartnerId: string
  editing: boolean
  onEdit: () => void
  onCancelEdit: () => void
  onSaved: () => Promise<void>
}) {
  const [agreement, setAgreement] = useState<CommercialAgreement>('none')
  const [rate, setRate] = useState('')
  const [type, setType] = useState<CommissionType>('percentage')
  const [basis, setBasis] = useState<CommissionBasis>('total')
  const [saving, setSaving] = useState(false)

  async function onPropose() {
    setSaving(true)
    try {
      await proposeTerms(servicePartnerId, hotelId, {
        commercialAgreement: agreement,
        commissionRate: rate.trim() ? Number(rate) : null,
        commissionType: type,
        commissionBasis: basis,
        bookingNotes: null,
      })
      await onSaved()
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <div className="hub-agreement hub-agreement-editing">
        <strong>{hotelName}</strong>
        <div className="terms-form">
          <select value={agreement} onChange={(event) => setAgreement(event.target.value as CommercialAgreement)}>
            {Object.entries(COMMERCIAL_AGREEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {agreement === 'partner_commission' ? (
            <>
              <input type="number" min={0} step="0.01" placeholder="Valore" value={rate} onChange={(event) => setRate(event.target.value)} />
              <select value={type} onChange={(event) => setType(event.target.value as CommissionType)}>
                {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select value={basis} onChange={(event) => setBasis(event.target.value as CommissionBasis)}>
                {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </>
          ) : null}
          <span className="directory-actions">
            <Button size="sm" variant="secondary" onClick={onCancelEdit}>Annulla</Button>
            <Button size="sm" disabled={saving} onClick={() => void onPropose()}>{saving ? 'Invio…' : 'Proponi'}</Button>
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="hub-agreement">
      <span>{hotelName}</span>
      <span className="directory-actions">
        <small className="muted">Nessuna condizione ancora definita</small>
        <Button size="sm" variant="secondary" onClick={onEdit}>Proponi condizioni</Button>
      </span>
    </div>
  )
}
