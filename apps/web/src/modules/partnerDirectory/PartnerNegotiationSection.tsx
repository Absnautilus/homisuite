import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { COMMERCIAL_AGREEMENT_LABELS, COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS } from '../dining/types'
import type { CommercialAgreement, CommissionBasis, CommissionType } from '../dining/types'
import { acceptHotelPartnerTerms, listHotelPartnerTerms, proposeHotelPartnerTerms } from './api'
import type { HotelPartnerTerms, SelfRegisterableKind } from './types'

const EMPTY_DRAFT = {
  commercial_agreement: 'none' as CommercialAgreement,
  commission_rate: null as number | null,
  commission_type: 'percentage' as CommissionType,
  commission_basis: 'total' as CommissionBasis,
  booking_notes: null as string | null,
}

// The negotiation half of what used to be HotelPartnerConnections's flat
// "Negoziazione condizioni" list -- now scoped to the one operator whose
// slide-over it's mounted inside (PartnerOperatorSlideOver), instead of a
// separate list the hotel had to cross-reference against the operator
// list by name. Finds its own row (or its absence) by filtering
// listHotelPartnerTerms down to this one servicePartnerId rather than
// adding a single-row read RPC just for this.
export function PartnerNegotiationSection({ hotelId, kind, servicePartnerId }: { hotelId: string; kind: SelfRegisterableKind; servicePartnerId: string }) {
  const [term, setTerm] = useState<HotelPartnerTerms | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      setError(null)
      const all = await listHotelPartnerTerms(supabase, hotelId, kind)
      setTerm(all.find((t) => t.servicePartnerId === servicePartnerId) ?? null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [hotelId, kind, servicePartnerId])

  useEffect(() => { void load() }, [load])

  function openEdit() {
    setDraft(term ? {
      commercial_agreement: term.commercialAgreement,
      commission_rate: term.commissionRate,
      commission_type: term.commissionType,
      commission_basis: term.commissionBasis,
      booking_notes: term.bookingNotes,
    } : EMPTY_DRAFT)
    setEditing(true)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await proposeHotelPartnerTerms(supabase, hotelId, servicePartnerId, {
        commercialAgreement: draft.commercial_agreement,
        commissionRate: draft.commission_rate,
        commissionType: draft.commission_type,
        commissionBasis: draft.commission_basis,
        bookingNotes: draft.booking_notes,
      })
      setEditing(false)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  async function accept() {
    setError(null)
    try {
      await acceptHotelPartnerTerms(supabase, hotelId, servicePartnerId)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  if (term === undefined) return <p className="muted" style={{ margin: 0 }}>Caricamento…</p>

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      {term ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            {COMMERCIAL_AGREEMENT_LABELS[term.commercialAgreement]}
            {term.commissionRate != null ? ` · ${term.commissionRate}${term.commissionType === 'percentage' ? '%' : '€'} (${COMMISSION_BASIS_LABELS[term.commissionBasis].toLowerCase()})` : ''}
          </p>
          {term.negotiationStatus === 'proposed' ? (
            <span className="muted" style={{ fontSize: 12 }}>
              {term.proposedBy === 'partner' ? 'Proposta del partner, in attesa della tua risposta' : 'In attesa che il partner accetti la tua proposta'}
            </span>
          ) : null}
        </div>
      ) : (
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Nessuna condizione commerciale ancora definita.</p>
      )}

      {editing ? (
        <form onSubmit={(e) => void submit(e)} style={{ display: 'grid', gap: 8 }}>
          <div className="dining-field-grid">
            <label className="form-field"><span>Tipo accordo</span>
              <Select id={`neg-agreement-${servicePartnerId}`} name="commercial_agreement" value={draft.commercial_agreement} onChange={(v) => setDraft((f) => ({ ...f, commercial_agreement: v as CommercialAgreement }))}>
                {Object.entries(COMMERCIAL_AGREEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Tipo provvigione</span>
              <Select id={`neg-type-${servicePartnerId}`} name="commission_type" value={draft.commission_type} onChange={(v) => setDraft((f) => ({ ...f, commission_type: v as CommissionType }))}>
                {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Calcolata</span>
              <Select id={`neg-basis-${servicePartnerId}`} name="commission_basis" value={draft.commission_basis} onChange={(v) => setDraft((f) => ({ ...f, commission_basis: v as CommissionBasis }))}>
                {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field">
              <span>Provvigione {draft.commission_type === 'percentage' ? '(%)' : '(€)'}</span>
              <input type="number" min={0} max={draft.commission_type === 'percentage' ? 100 : undefined} step="0.01"
                value={draft.commission_rate ?? ''}
                onChange={(e) => setDraft((f) => ({ ...f, commission_rate: e.target.value ? Number(e.target.value) : null }))}
              />
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Annulla</Button>
            <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Invio…' : 'Invia proposta'}</Button>
          </div>
        </form>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {term?.negotiationStatus === 'proposed' && term.proposedBy === 'partner' ? (
            <Button variant="primary" size="sm" onClick={() => void accept()}>Accetta proposta</Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={openEdit}>
            {term === null ? 'Proponi condizioni' : term.negotiationStatus === 'proposed' ? 'Proponi altro' : 'Proponi modifica'}
          </Button>
        </div>
      )}
    </div>
  )
}
