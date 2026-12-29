import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Check, Search, X } from 'lucide-react'
import { Button } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { COMMERCIAL_AGREEMENT_LABELS, COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS } from '../dining/types'
import type { CommercialAgreement, CommissionBasis, CommissionType } from '../dining/types'
import {
  acceptHotelPartnerTerms, createHotelPartnerRequest, listHotelPartnerRequests, listHotelPartnerTerms,
  proposeHotelPartnerTerms, respondToHotelPartnerRequest, searchPartnerDirectory,
} from './api'
import type { HotelPartnerRequest, HotelPartnerTerms, PartnerDirectoryResult, SelfRegisterableKind } from './types'

interface HotelPartnerConnectionsProps {
  hotelId: string
  canManage: boolean
  kind: SelfRegisterableKind
  // "compagnia taxi" / "ristorante partner" / "operatore esperienze" --
  // singular, lowercase, used inline ("Nessuna richiesta inviata a
  // ristorante partner" reads oddly, so callers phrase around it -- see the
  // literal strings below instead of interpolating a generic noun in every
  // sentence).
}

const EMPTY_TERMS_DRAFT = {
  commercial_agreement: 'none' as CommercialAgreement,
  commission_rate: null as number | null,
  commission_type: 'percentage' as CommissionType,
  commission_basis: 'total' as CommissionBasis,
  booking_notes: null as string | null,
}

// Mounted inside each of Transfer's/Dining's/Experiences' own Partner tab
// (PartnerTab.tsx, PartnerAccountsSection.tsx), one instance per kind --
// the three new pieces the self-registration/directory work (see the two
// 20261230* migrations) added on the *hotel* side, symmetric to apps/
// partner's own HotelConnections.tsx: search-and-invite (paywalled by the
// partner_directory module, same entitlements check every other module tab
// already uses), incoming/outgoing connection requests, and terms
// negotiation (propose/accept) layered on top of the existing direct-write
// terms forms those two files already have -- this doesn't replace either,
// it's the counter-proposal path for when the *partner* is the one who
// wants different terms.
export function HotelPartnerConnections({ hotelId, canManage, kind }: HotelPartnerConnectionsProps) {
  const runtime = useModuleRuntime()
  const directoryEnabled = runtime.entitlements.some((item) => item.enabled && item.slug === 'partner_directory')

  const [requests, setRequests] = useState<HotelPartnerRequest[] | null>(null)
  const [terms, setTerms] = useState<HotelPartnerTerms[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PartnerDirectoryResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [invitingId, setInvitingId] = useState<string | null>(null)
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set())

  const [proposingFor, setProposingFor] = useState<string | null>(null)
  const [proposalDraft, setProposalDraft] = useState(EMPTY_TERMS_DRAFT)
  const [proposing, setProposing] = useState(false)
  const [respondingId, setRespondingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      const [requestList, termsList] = await Promise.all([
        listHotelPartnerRequests(supabase, hotelId, kind),
        listHotelPartnerTerms(supabase, hotelId, kind),
      ])
      setRequests(requestList)
      setTerms(termsList)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [hotelId, kind])

  useEffect(() => { void load() }, [load])

  async function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearching(true)
    setError(null)
    try {
      setResults(await searchPartnerDirectory(supabase, hotelId, kind, query))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSearching(false)
    }
  }

  async function invite(result: PartnerDirectoryResult) {
    setInvitingId(result.id)
    setError(null)
    try {
      await createHotelPartnerRequest(supabase, hotelId, result.id, null)
      setInvitedIds((prev) => new Set(prev).add(result.id))
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setInvitingId(null)
    }
  }

  async function respond(request: HotelPartnerRequest, accept: boolean) {
    setRespondingId(request.id)
    setError(null)
    try {
      await respondToHotelPartnerRequest(supabase, request.id, accept)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setRespondingId(null)
    }
  }

  function openProposalForm(servicePartnerId: string, existing: HotelPartnerTerms | null) {
    setProposingFor(servicePartnerId)
    setProposalDraft(existing ? {
      commercial_agreement: existing.commercialAgreement,
      commission_rate: existing.commissionRate,
      commission_type: existing.commissionType,
      commission_basis: existing.commissionBasis,
      booking_notes: existing.bookingNotes,
    } : EMPTY_TERMS_DRAFT)
  }

  async function submitProposal(event: FormEvent<HTMLFormElement>, servicePartnerId: string) {
    event.preventDefault()
    setProposing(true)
    setError(null)
    try {
      await proposeHotelPartnerTerms(supabase, hotelId, servicePartnerId, {
        commercialAgreement: proposalDraft.commercial_agreement,
        commissionRate: proposalDraft.commission_rate,
        commissionType: proposalDraft.commission_type,
        commissionBasis: proposalDraft.commission_basis,
        bookingNotes: proposalDraft.booking_notes,
      })
      setProposingFor(null)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setProposing(false)
    }
  }

  async function accept(servicePartnerId: string) {
    setError(null)
    try {
      await acceptHotelPartnerTerms(supabase, hotelId, servicePartnerId)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const incoming = (requests ?? []).filter((r) => r.initiatedBy === 'partner' && r.status === 'pending')
  const outgoing = (requests ?? []).filter((r) => r.initiatedBy === 'hotel' && r.status === 'pending')
  // Accepted connections with no service_partner_terms row yet -- the
  // normal case for restaurant/experience_operator (acceptance doesn't
  // auto-create one, see respond_to_partner_hotel_request's own comment),
  // and the one case neither side otherwise has any way to start
  // negotiating from, since the form below only ever rendered for an
  // *existing* terms row.
  const acceptedWithoutTerms = (requests ?? [])
    .filter((r) => r.status === 'accepted' && !(terms ?? []).some((t) => t.servicePartnerId === r.servicePartnerId))

  if (!canManage) return null

  return (
    <section className="shell-card">
      <div className="section-heading" style={{ padding: '16px 20px 0' }}>
        <h2>Vetrina partner</h2>
        <p>Cerca e invita nuovi partner, gestisci le richieste di collaborazione e negozia le condizioni commerciali.</p>
      </div>
      <div style={{ padding: '16px 20px 20px', display: 'grid', gap: 20 }}>
        {error ? <p className="form-error" role="alert">{error}</p> : null}

        <div style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ fontSize: 14, margin: 0 }}>Cerca partner</h3>
          {!directoryEnabled ? (
            <p className="muted" style={{ margin: 0 }}>
              La Vetrina Partner è una funzione a pagamento non ancora attiva per questa struttura. Puoi comunque ricevere e rispondere a richieste da partner che ti cercano loro.
            </p>
          ) : (
            <>
              <form onSubmit={runSearch} style={{ display: 'flex', gap: 8 }}>
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome dell'attività" style={{ flex: 1 }} />
                <Button type="submit" variant="secondary" disabled={searching}>
                  <Search size={15} style={{ marginRight: 6 }} />{searching ? 'Ricerca…' : 'Cerca'}
                </Button>
              </form>
              {results !== null ? (
                results.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>Nessun risultato.</p>
                ) : (
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                    {results.map((result) => (
                      <li key={result.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span>{result.name}</span>
                        <Button variant="secondary" size="sm" disabled={invitingId === result.id || invitedIds.has(result.id)} onClick={() => void invite(result)}>
                          {invitedIds.has(result.id) ? 'Invitata' : invitingId === result.id ? 'Invio…' : 'Invita'}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </>
          )}
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ fontSize: 14, margin: 0 }}>Richieste ricevute</h3>
          {requests === null ? (
            <p className="muted" style={{ margin: 0 }}>Caricamento…</p>
          ) : incoming.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Nessuna richiesta in attesa.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
              {incoming.map((request) => (
                <li key={request.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>{request.partnerName}{request.message ? ` · "${request.message}"` : ''}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button variant="secondary" size="sm" disabled={respondingId === request.id} onClick={() => void respond(request, true)}>
                      <Check size={14} style={{ marginRight: 4 }} />Accetta
                    </Button>
                    <Button variant="ghost" size="sm" disabled={respondingId === request.id} onClick={() => void respond(request, false)}>
                      <X size={14} style={{ marginRight: 4 }} />Rifiuta
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {outgoing.length > 0 ? (
            <>
              <h3 style={{ fontSize: 14, margin: '8px 0 0' }}>Richieste inviate</h3>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {outgoing.map((request) => (
                  <li key={request.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span>{request.partnerName}</span>
                    <span className="muted" style={{ fontSize: 12 }}>In attesa di risposta</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ fontSize: 14, margin: 0 }}>Negoziazione condizioni</h3>
          {terms === null ? (
            <p className="muted" style={{ margin: 0 }}>Caricamento…</p>
          ) : terms.length === 0 && acceptedWithoutTerms.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>Nessuna collaborazione attiva per cui negoziare condizioni.</p>
          ) : (
            <>
              {acceptedWithoutTerms.map((request) => (
                <div key={request.servicePartnerId} style={{ border: '1px solid var(--line, #e3e5f3)', borderRadius: 12, padding: 14, display: 'grid', gap: 8 }}>
                  <strong>{request.partnerName}</strong>
                  {proposingFor === request.servicePartnerId ? (
                    <form onSubmit={(e) => void submitProposal(e, request.servicePartnerId)} style={{ display: 'grid', gap: 8 }}>
                      <div className="dining-field-grid">
                        <label className="form-field"><span>Tipo accordo</span>
                          <Select id={`proposal-agreement-${request.servicePartnerId}`} name="commercial_agreement" value={proposalDraft.commercial_agreement} onChange={(v) => setProposalDraft((f) => ({ ...f, commercial_agreement: v as CommercialAgreement }))}>
                            {Object.entries(COMMERCIAL_AGREEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </Select>
                        </label>
                        <label className="form-field"><span>Tipo provvigione</span>
                          <Select id={`proposal-type-${request.servicePartnerId}`} name="commission_type" value={proposalDraft.commission_type} onChange={(v) => setProposalDraft((f) => ({ ...f, commission_type: v as CommissionType }))}>
                            {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </Select>
                        </label>
                        <label className="form-field"><span>Calcolata</span>
                          <Select id={`proposal-basis-${request.servicePartnerId}`} name="commission_basis" value={proposalDraft.commission_basis} onChange={(v) => setProposalDraft((f) => ({ ...f, commission_basis: v as CommissionBasis }))}>
                            {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </Select>
                        </label>
                        <label className="form-field">
                          <span>Provvigione {proposalDraft.commission_type === 'percentage' ? '(%)' : '(€)'}</span>
                          <input type="number" min={0} max={proposalDraft.commission_type === 'percentage' ? 100 : undefined} step="0.01"
                            value={proposalDraft.commission_rate ?? ''}
                            onChange={(e) => setProposalDraft((f) => ({ ...f, commission_rate: e.target.value ? Number(e.target.value) : null }))}
                          />
                        </label>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <Button type="button" variant="ghost" onClick={() => setProposingFor(null)}>Annulla</Button>
                        <Button type="submit" variant="primary" disabled={proposing}>{proposing ? 'Invio…' : 'Invia proposta'}</Button>
                      </div>
                    </form>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="muted" style={{ fontSize: 13 }}>Nessuna condizione commerciale ancora definita.</span>
                      <Button variant="secondary" size="sm" onClick={() => openProposalForm(request.servicePartnerId, null)}>Proponi condizioni</Button>
                    </div>
                  )}
                </div>
              ))}
              {terms.map((term) => (
              <div key={term.servicePartnerId} style={{ border: '1px solid var(--line, #e3e5f3)', borderRadius: 12, padding: 14, display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <strong>{term.partnerName}</strong>
                  {term.negotiationStatus === 'proposed' ? (
                    <span className="muted" style={{ fontSize: 12 }}>
                      {term.proposedBy === 'partner' ? 'Proposta del partner, in attesa della tua risposta' : 'In attesa che il partner accetti la tua proposta'}
                    </span>
                  ) : null}
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                  {COMMERCIAL_AGREEMENT_LABELS[term.commercialAgreement]}
                  {term.commissionRate != null ? ` · ${term.commissionRate}${term.commissionType === 'percentage' ? '%' : '€'} (${COMMISSION_BASIS_LABELS[term.commissionBasis].toLowerCase()})` : ''}
                </p>

                {proposingFor === term.servicePartnerId ? (
                  <form onSubmit={(e) => void submitProposal(e, term.servicePartnerId)} style={{ display: 'grid', gap: 8 }}>
                    <div className="dining-field-grid">
                      <label className="form-field"><span>Tipo accordo</span>
                        <Select id={`proposal-agreement-${term.servicePartnerId}`} name="commercial_agreement" value={proposalDraft.commercial_agreement} onChange={(v) => setProposalDraft((f) => ({ ...f, commercial_agreement: v as CommercialAgreement }))}>
                          {Object.entries(COMMERCIAL_AGREEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </Select>
                      </label>
                      <label className="form-field"><span>Tipo provvigione</span>
                        <Select id={`proposal-type-${term.servicePartnerId}`} name="commission_type" value={proposalDraft.commission_type} onChange={(v) => setProposalDraft((f) => ({ ...f, commission_type: v as CommissionType }))}>
                          {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </Select>
                      </label>
                      <label className="form-field"><span>Calcolata</span>
                        <Select id={`proposal-basis-${term.servicePartnerId}`} name="commission_basis" value={proposalDraft.commission_basis} onChange={(v) => setProposalDraft((f) => ({ ...f, commission_basis: v as CommissionBasis }))}>
                          {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </Select>
                      </label>
                      <label className="form-field">
                        <span>Provvigione {proposalDraft.commission_type === 'percentage' ? '(%)' : '(€)'}</span>
                        <input type="number" min={0} max={proposalDraft.commission_type === 'percentage' ? 100 : undefined} step="0.01"
                          value={proposalDraft.commission_rate ?? ''}
                          onChange={(e) => setProposalDraft((f) => ({ ...f, commission_rate: e.target.value ? Number(e.target.value) : null }))}
                        />
                      </label>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <Button type="button" variant="ghost" onClick={() => setProposingFor(null)}>Annulla</Button>
                      <Button type="submit" variant="primary" disabled={proposing}>{proposing ? 'Invio…' : 'Invia proposta'}</Button>
                    </div>
                  </form>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    {term.negotiationStatus === 'proposed' && term.proposedBy === 'partner' ? (
                      <Button variant="primary" size="sm" onClick={() => void accept(term.servicePartnerId)}>Accetta proposta</Button>
                    ) : null}
                    <Button variant="secondary" size="sm" onClick={() => openProposalForm(term.servicePartnerId, term)}>
                      {term.negotiationStatus === 'proposed' ? 'Proponi altro' : 'Proponi modifica'}
                    </Button>
                  </div>
                )}
              </div>
              ))}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
