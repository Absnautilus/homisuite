import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, useUndo, ExperienceChoices, QuoteSummary, experienceQuote, DatePicker, Modal, TimePicker, useRememberedState } from '@homisuite/ui'
import { Check, Plus, Search } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import {
  confirmExperienceReservation, createReservation, listExperiences, listReservations, setReservationCompleted,
  subscribeToExperiences, setReservationStatusDirect, subscribeToReservations, updateReservationPricing, type CreateReservationInput,
} from './api'
import type { Experience, ExperienceReservationRequest } from './types'
import { EXPERIENCE_CONFIRMATION_STATUS_LABELS } from './types'
import { readableExperiencesError } from './readableExperiencesError'
import { BookingDetailSlideOver } from './BookingDetailSlideOver'

function formatEuro(value: number): string {
  return `€ ${value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// Unit price is per guest -- the total a reservation actually bills for is
// the price × party_size, same reasoning as the mockup's own "×2 pax" note.
function reservationTotal(reservation: Pick<ExperienceReservationRequest, 'accepted_quote' | 'unit_price' | 'discount_amount' | 'surcharge_amount' | 'party_size'>): number | null {
  if (reservation.unit_price == null) return null
  return reservation.unit_price * (reservation.accepted_quote?.tier?.mode === 'group' ? 1 : reservation.party_size) - reservation.discount_amount + reservation.surcharge_amount
}

interface ReservationsTabProps {
  hotelId: string
  canManage: boolean
}

export function ReservationsTab({ hotelId, canManage }: ReservationsTabProps) {
  const pushUndo = useUndo()
  const [reservations, setReservations] = useState<ExperienceReservationRequest[]>([])
  const [experiences, setExperiences] = useState<Experience[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useRememberedState('experiences.createReservationOpen', false)
  const [detailId, setDetailId] = useRememberedState<string | null>('experiences.detailReservationId', null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [respondingId, setRespondingId] = useState<string | null>(null)
  const [completingId, setCompletingId] = useState<string | null>(null)
  const [priceEditorIds, setPriceEditorIds] = useState<Set<string>>(new Set())

  // Honors Home's "apri nel modulo" deep link (?open=<id>) -- a brand new
  // tab/session, so it can't reuse the in-memory remembered-state store a
  // same-tab navigation would. Runs once.
  useEffect(() => {
    const openId = new URLSearchParams(window.location.search).get('open')
    if (openId) setDetailId(openId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextReservations, nextExperiences] = await Promise.all([
        listReservations(supabase, hotelId),
        listExperiences(supabase, hotelId),
      ])
      setReservations(nextReservations)
      setExperiences(nextExperiences)
    } catch (cause) {
      setError(readableExperiencesError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const unsubscribe = subscribeToReservations(supabase, hotelId, () => void load())
    const catalog = subscribeToExperiences(supabase, hotelId, () => void load())
    return () => { unsubscribe(); catalog() }
  }, [hotelId, load])

  const experienceName = (id: string) => experiences.find((e) => e.id === id)?.name ?? '—'

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return reservations.filter((r) => {
      if (statusFilter && r.confirmation_status !== statusFilter) return false
      if (q) {
        const haystack = [r.guest_name, r.room_number ?? '', r.booking_reference ?? '', experienceName(r.experience_id), r.special_requests ?? '', r.staff_notes ?? ''].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservations, search, statusFilter, experiences])

  const selectedReservation = reservations.find((r) => r.id === detailId) ?? null

  async function respond(reservation: ExperienceReservationRequest, status: 'confirmed' | 'declined') {
    setRespondingId(reservation.id)
    setRowError(null)
    try {
      await confirmExperienceReservation(supabase, reservation.id, status, null)
      pushUndo({ message: 'Risposta salvata', undo: async () => {
        await setReservationStatusDirect(supabase, reservation.id, 'pending', status)
        await load()
      } })
      await load()
    } catch (cause) {
      setRowError(readableExperiencesError(cause))
    } finally {
      setRespondingId(null)
    }
  }

  async function toggleCompleted(reservation: ExperienceReservationRequest) {
    setCompletingId(reservation.id)
    setRowError(null)
    try {
      await setReservationCompleted(supabase, reservation.id, !reservation.completed_at)
      pushUndo({ message: 'Completamento aggiornato', undo: async () => {
        await setReservationCompleted(supabase, reservation.id, !!reservation.completed_at)
        await load()
      } })
      await load()
    } catch (cause) {
      setRowError(readableExperiencesError(cause))
    } finally {
      setCompletingId(null)
    }
  }

  function togglePriceEditor(reservationId: string) {
    setPriceEditorIds((current) => {
      const next = new Set(current)
      if (next.has(reservationId)) next.delete(reservationId)
      else next.add(reservationId)
      return next
    })
  }

  async function savePricing(reservation: ExperienceReservationRequest, changes: Partial<Pick<ExperienceReservationRequest, 'unit_price' | 'discount_amount' | 'surcharge_amount'>>) {
    try {
      await updateReservationPricing(supabase, reservation.id, changes)
      pushUndo({ message: 'Prezzo aggiornato', undo: async () => {
        const { unit_price, discount_amount, surcharge_amount } = reservation
        await updateReservationPricing(supabase, reservation.id, { unit_price, discount_amount, surcharge_amount })
        await load()
      } })
      await load()
    } catch (cause) {
      setRowError(readableExperiencesError(cause))
    }
  }

  return (
    <>
      <FullscreenableCard label="Prenotazioni">
        <div className="section-heading split">
          <div>
            <h2>Prenotazioni</h2>
            <p>Tutte le richieste di prenotazione per le esperienze, comprese quelle inserite manualmente.</p>
          </div>
          {canManage && experiences.length > 0 ? <button className="primary-action" type="button" onClick={() => setCreateOpen(true)}><Plus size={17} /> Aggiungi prenotazione</button> : null}
        </div>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        {!loading && experiences.length === 0 ? (
          <p className="muted dining-empty-hint">Crea prima un'esperienza nella scheda "Esperienze".</p>
        ) : (
          <>
          <div className="dining-grid-toolbar">
            <div className="dining-search-box">
              <Search size={15} />
              <input type="search" placeholder="Cerca ospite, camera, esperienza…" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
            <Select id="experiences-status-filter" name="status-filter" value={statusFilter} onChange={setStatusFilter}>
              <option value="">Tutti gli stati</option>
              {Object.entries(EXPERIENCE_CONFIRMATION_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </div>
          {rowError ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{rowError}</div> : null}
          <div className="dining-grid-wrap">
            <table className="dining-dense">
              <thead>
                <tr>
                  <th>Data</th><th>Ora</th><th>Camera</th><th>Ospite</th><th>Esperienza</th><th>Pax</th><th>Stato</th><th>Prezzo</th><th>Pagamento</th><th>Completato</th><th>Richieste</th><th></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((reservation) => {
                  const total = reservationTotal(reservation)
                  const priceEditorOpen = priceEditorIds.has(reservation.id)
                  const canComplete = reservation.confirmation_status === 'confirmed' || Boolean(reservation.completed_at)
                  return (
                  <Fragment key={reservation.id}>
                  <tr
                    className={reservation.confirmation_status === 'cancelled' ? 'dining-row-cancelled' : undefined}
                    onClick={() => setDetailId(reservation.id)}
                  >
                    <td>{new Date(`${reservation.reservation_date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</td>
                    <td>{reservation.reservation_time.slice(0, 5)}</td>
                    <td>{reservation.room_number ?? '—'}</td>
                    <td>{reservation.guest_name}</td>
                    <td>{experienceName(reservation.experience_id)} {reservation.accepted_quote?.variant?.name}</td>
                    <td>{reservation.party_size}</td>
                    <td><span className={`dining-pill status-${reservation.confirmation_status}`}>{EXPERIENCE_CONFIRMATION_STATUS_LABELS[reservation.confirmation_status]}</span></td>
                    <td onClick={(event) => event.stopPropagation()}>
                      {canManage ? (
                        <button type="button" className={`price-pill${total != null ? ' is-set' : ''}`} disabled={!!reservation.variant_id} onClick={() => togglePriceEditor(reservation.id)}>
                          {total != null ? formatEuro(total) : '€ Aggiungi prezzo'}
                        </button>
                      ) : total != null ? formatEuro(total) : '—'}
                    </td>
                    <td>
                      {total == null ? '—' : (
                        <span className={`dining-pill status-${reservation.payment_status}`}>
                          {reservation.payment_status === 'paid' ? 'Pagato' : 'Da pagare'}
                        </span>
                      )}
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <button
                        type="button"
                        className={`flag-checkbox${reservation.completed_at ? ' is-checked' : ''}`}
                        aria-pressed={Boolean(reservation.completed_at)}
                        aria-label={reservation.completed_at ? 'Segnato come completato' : 'Segna come completato'}
                        disabled={!canManage || !canComplete || completingId === reservation.id}
                        title={!canComplete ? 'Puoi segnare come completata solo una prenotazione confermata.' : undefined}
                        onClick={() => void toggleCompleted(reservation)}
                      >
                        {reservation.completed_at ? <Check size={13} /> : null}
                      </button>
                    </td>
                    <td>{reservation.special_requests ?? '—'}</td>
                    <td onClick={(event) => event.stopPropagation()}>
                      {canManage && reservation.confirmation_status === 'pending' ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button variant="secondary" size="sm" disabled={respondingId === reservation.id} onClick={() => void respond(reservation, 'declined')}>Rifiuta</Button>
                          <Button variant="primary" size="sm" disabled={respondingId === reservation.id} onClick={() => void respond(reservation, 'confirmed')}>
                            {respondingId === reservation.id ? 'Invio…' : 'Conferma'}
                          </Button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                  {priceEditorOpen ? (
                    <PriceEditorRow
                      colSpan={11}
                      unitPrice={reservation.unit_price}
                      discount={reservation.discount_amount}
                      surcharge={reservation.surcharge_amount}
                      multiplier={reservation.party_size}
                      onSave={(changes) => savePricing(reservation, changes)}
                    />
                  ) : null}
                  </Fragment>
                  )
                })}
              </tbody>
            </table>
            {visible.length === 0 ? <p className="muted" style={{ padding: 24, textAlign: 'center' }}>Nessuna prenotazione trovata.</p> : null}
          </div>
          </>
        )}
      </FullscreenableCard>
      <CreateReservationModal
        open={createOpen}
        experiences={experiences}
        hotelId={hotelId}
        onClose={() => setCreateOpen(false)}
        onSaved={async () => { setCreateOpen(false); await load() }}
      />
      <BookingDetailSlideOver
        reservation={selectedReservation}
        experiences={experiences}
        canManage={canManage}
        onClose={() => setDetailId(null)}
        onChanged={load}
      />
    </>
  )
}

function CreateReservationModal({ open, experiences, hotelId, onClose, onSaved }: {
  open: boolean
  experiences: Experience[]
  hotelId: string
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()
  const [experienceId, setExperienceId] = useState('')
  const [variant, setVariant] = useState('')
  const [count, setCount] = useState(2)
  const selected = experiences.find(x => x.id === experienceId)
  const quote = selected && experienceQuote(selected, variant, count)
  const [reservationDate, setReservationDate] = useState('')
  const [reservationTime, setReservationTime] = useState('')

  useEffect(() => {
    if (open) {
      setSaving(false)
      setError(null)
      setCount(2)
      setVariant('')
      setExperienceId(experiences[0]?.id ?? '')
      setReservationDate('')
      setReservationTime('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!experienceId || !quote) {
      setError('Indica l’esperienza.')
      return
    }
    if (!reservationDate || !reservationTime) {
      setError('Indica data e ora della prenotazione.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const form = new FormData(event.currentTarget)
      const input: CreateReservationInput = {
        experience_id: experienceId,
        variant_id: variant || null,
        room_number: String(form.get('room_number') || '') || null,
        guest_name: String(form.get('guest_name')),
        party_size: Number(form.get('party_size')),
        reservation_date: reservationDate,
        reservation_time: reservationTime,
        booking_reference: String(form.get('booking_reference') || '') || null,
        special_requests: String(form.get('special_requests') || '') || null,
        staff_notes: String(form.get('staff_notes') || '') || null,
      }
      const created = await createReservation(supabase, hotelId, null, input)
      pushUndo({ message: 'Prenotazione creata', undo: async () => {
        const { error } = await supabase.from('experience_reservation_requests').delete()
          .eq('id', created.id).eq('updated_at', created.updated_at).select('id').single()
        if (error) throw error
        await onSaved()
      } })
      await onSaved()
    } catch (cause) {
      setError(readableExperiencesError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Aggiungi prenotazione"
      description="Per una prenotazione presa telefonicamente o di persona."
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="experience-reservation-form" disabled={saving || !quote}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="experience-reservation-form" onSubmit={submit}>
        <label className="form-field"><span>Esperienza *</span>
          <Select id="reservation-experience" name="experience_id" value={experienceId} onChange={id => { setExperienceId(id); setVariant('') }}>
            {experiences.map((experience) => <option key={experience.id} value={experience.id}>{experience.name}</option>)}
          </Select>
        </label>
        {selected?.variants.length ? <ExperienceChoices options={selected.variants} selected={variant}
          labels={{ heading: 'Scegli un’opzione', participants: 'Persone', person: 'a persona', group: 'a gruppo' }}
          onSelect={id => {
            setVariant(id)
            const option = selected.variants.find(v => v.id === id)
            if (option && !option.tiers.some(t => count >= t.min && count <= t.max)) setCount(option.tiers[0].min)
          }} /> : null}
        {(!selected?.variants.length || variant) && <>
        <label className="form-field"><span>Nome ospite</span><input name="guest_name" required minLength={1} maxLength={120} /></label>
        <label className="form-field"><span>N. prenotazione</span><input name="booking_reference" maxLength={40} placeholder="Numero prenotazione dell'ospite" /></label>
        <label className="form-field"><span>Camera</span><input name="room_number" maxLength={20} /></label>
        <label className="form-field"><span>Data</span><DatePicker value={reservationDate} onChange={setReservationDate} ariaLabel="Data prenotazione" /></label>
        <label className="form-field"><span>Ora</span><TimePicker value={reservationTime} onChange={setReservationTime} ariaLabel="Ora prenotazione" /></label>
        <label className="form-field"><span>Numero persone</span><input name="party_size" type="number" min={1} max={selected?.variants.find(v => v.id === variant)?.capacity ?? 50} required value={count || ''} onChange={event => setCount(+event.target.value)} /></label>
        <QuoteSummary quote={quote} />
        {!quote && variant && <p role="alert">Nessuna tariffa disponibile per questo numero di persone.</p>}
        <label className="form-field"><span>Richieste particolari</span><textarea name="special_requests" rows={2} maxLength={500} spellCheck={false} /></label>
        <label className="form-field"><span>Note interne</span><textarea name="staff_notes" rows={2} maxLength={500} spellCheck={false} /></label>
        </>}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}

// Same shape as Specials' own PriceEditorRow (one field per blur, local
// state mirrors the reservation but edits freely while typing), with one
// addition: unit_price is per guest, so the live total multiplies by
// party_size the way reservationTotal above already does.
function PriceEditorRow({ unitPrice, discount, surcharge, multiplier, colSpan, onSave }: {
  unitPrice: number | null
  discount: number
  surcharge: number
  multiplier: number
  colSpan: number
  onSave: (changes: Partial<Pick<ExperienceReservationRequest, 'unit_price' | 'discount_amount' | 'surcharge_amount'>>) => Promise<void>
}) {
  const [price, setPrice] = useState(unitPrice != null ? String(unitPrice) : '')
  const [disc, setDisc] = useState(String(discount))
  const [sur, setSur] = useState(String(surcharge))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setPrice(unitPrice != null ? String(unitPrice) : '')
    setDisc(String(discount))
    setSur(String(surcharge))
  }, [unitPrice, discount, surcharge])

  const total = price.trim() === '' ? null : Number(price || 0) * multiplier - Number(disc || 0) + Number(sur || 0)

  async function commit(field: 'unit_price' | 'discount_amount' | 'surcharge_amount', raw: string) {
    if (field === 'unit_price') {
      const num = raw.trim() === '' ? null : Number(raw)
      if (num != null && (Number.isNaN(num) || num < 0)) return
      if (num === unitPrice) return
      setSaving(true)
      try { await onSave({ unit_price: num }) } finally { setSaving(false) }
      return
    }
    const num = Number(raw || 0)
    if (Number.isNaN(num) || num < 0) return
    const current = field === 'discount_amount' ? discount : surcharge
    if (num === current) return
    setSaving(true)
    try { await onSave({ [field]: num }) } finally { setSaving(false) }
  }

  return (
    <tr className="price-editor-row" onClick={(event) => event.stopPropagation()}>
      <td colSpan={colSpan}>
        <div className="price-editor-grid">
          <label className="form-field">
            <span>Prezzo a persona</span>
            <input type="number" min={0} step={0.5} value={price} disabled={saving} onChange={(e) => setPrice(e.target.value)} onBlur={(e) => void commit('unit_price', e.target.value)} />
          </label>
          <label className="form-field">
            <span>Sconto (€)</span>
            <input type="number" min={0} step={0.5} value={disc} disabled={saving} onChange={(e) => setDisc(e.target.value)} onBlur={(e) => void commit('discount_amount', e.target.value)} />
          </label>
          <label className="form-field">
            <span>Maggiorazione (€)</span>
            <input type="number" min={0} step={0.5} value={sur} disabled={saving} onChange={(e) => setSur(e.target.value)} onBlur={(e) => void commit('surcharge_amount', e.target.value)} />
          </label>
          <div className="price-editor-total">
            <span>Totale{multiplier > 1 ? ` (×${multiplier} pax)` : ''}</span>
            <b>{total != null ? formatEuro(total) : '—'}</b>
          </div>
        </div>
      </td>
    </tr>
  )
}
