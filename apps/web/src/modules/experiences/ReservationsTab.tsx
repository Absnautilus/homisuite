import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, DatePicker, Modal, TimePicker, useRememberedState } from '@homisuite/ui'
import { Plus, Search } from 'lucide-react'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { confirmExperienceReservation, createReservation, listExperiences, listReservations, subscribeToReservations, type CreateReservationInput } from './api'
import type { Experience, ExperienceReservationRequest } from './types'
import { EXPERIENCE_CONFIRMATION_STATUS_LABELS } from './types'
import { readableExperiencesError } from './readableExperiencesError'
import { BookingDetailSlideOver } from './BookingDetailSlideOver'

interface ReservationsTabProps {
  hotelId: string
  canManage: boolean
}

export function ReservationsTab({ hotelId, canManage }: ReservationsTabProps) {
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
    return () => unsubscribe()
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
      await load()
    } catch (cause) {
      setRowError(readableExperiencesError(cause))
    } finally {
      setRespondingId(null)
    }
  }

  return (
    <>
      <div className="section-heading split" style={{ marginBottom: 14 }}>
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
        <section className="shell-card">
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
                  <th>Data</th><th>Ora</th><th>Camera</th><th>Ospite</th><th>Esperienza</th><th>Pax</th><th>Stato</th><th>Richieste</th><th></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((reservation) => (
                  <tr
                    key={reservation.id}
                    className={reservation.confirmation_status === 'cancelled' ? 'dining-row-cancelled' : undefined}
                    onClick={() => setDetailId(reservation.id)}
                  >
                    <td>{new Date(`${reservation.reservation_date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</td>
                    <td>{reservation.reservation_time.slice(0, 5)}</td>
                    <td>{reservation.room_number ?? '—'}</td>
                    <td>{reservation.guest_name}</td>
                    <td>{experienceName(reservation.experience_id)}</td>
                    <td>{reservation.party_size}</td>
                    <td><span className={`dining-pill status-${reservation.confirmation_status}`}>{EXPERIENCE_CONFIRMATION_STATUS_LABELS[reservation.confirmation_status]}</span></td>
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
                ))}
              </tbody>
            </table>
            {visible.length === 0 ? <p className="muted" style={{ padding: 24, textAlign: 'center' }}>Nessuna prenotazione trovata.</p> : null}
          </div>
        </section>
      )}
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
  const [experienceId, setExperienceId] = useState('')
  const [reservationDate, setReservationDate] = useState('')
  const [reservationTime, setReservationTime] = useState('')

  useEffect(() => {
    if (open) {
      setSaving(false)
      setError(null)
      setExperienceId(experiences[0]?.id ?? '')
      setReservationDate('')
      setReservationTime('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!experienceId) {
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
        room_number: String(form.get('room_number') || '') || null,
        guest_name: String(form.get('guest_name')),
        party_size: Number(form.get('party_size')),
        reservation_date: reservationDate,
        reservation_time: reservationTime,
        booking_reference: String(form.get('booking_reference') || '') || null,
        special_requests: String(form.get('special_requests') || '') || null,
        staff_notes: String(form.get('staff_notes') || '') || null,
      }
      await createReservation(supabase, hotelId, null, input)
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
          <Button variant="primary" type="submit" form="experience-reservation-form" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="experience-reservation-form" onSubmit={submit}>
        <label className="form-field"><span>Esperienza *</span>
          <Select id="reservation-experience" name="experience_id" value={experienceId} onChange={setExperienceId}>
            {experiences.map((experience) => <option key={experience.id} value={experience.id}>{experience.name}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Nome ospite</span><input name="guest_name" required minLength={1} maxLength={120} /></label>
        <label className="form-field"><span>N. prenotazione</span><input name="booking_reference" maxLength={40} placeholder="Numero prenotazione dell'ospite" /></label>
        <label className="form-field"><span>Camera</span><input name="room_number" maxLength={20} /></label>
        <label className="form-field"><span>Data</span><DatePicker value={reservationDate} onChange={setReservationDate} ariaLabel="Data prenotazione" /></label>
        <label className="form-field"><span>Ora</span><TimePicker value={reservationTime} onChange={setReservationTime} ariaLabel="Ora prenotazione" /></label>
        <label className="form-field"><span>Numero persone</span><input name="party_size" type="number" min={1} max={50} required defaultValue={2} /></label>
        <label className="form-field"><span>Richieste particolari</span><textarea name="special_requests" rows={2} maxLength={500} spellCheck={false} /></label>
        <label className="form-field"><span>Note interne</span><textarea name="staff_notes" rows={2} maxLength={500} spellCheck={false} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}
