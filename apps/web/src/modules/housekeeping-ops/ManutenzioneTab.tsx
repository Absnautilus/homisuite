import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Modal } from '@homisuite/ui'
import { Check, MapPin, Pencil, Plus, Trash2 } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { AttachmentsSection } from './AttachmentsSection'
import {
  assignMaintenanceTicket,
  createMaintenanceTicket,
  deleteMaintenanceTicket,
  listMaintenanceOriginCandidates,
  listMaintenanceTickets,
  listStaffRoster,
  resolveMaintenanceTicket,
  revertMaintenanceTicketStatus,
  setMaintenanceTicketStatus,
  subscribeToMaintenanceTickets,
  updateMaintenanceTicket,
} from './api'
import {
  MAINTENANCE_ESCALATION_REASON_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_PRIORITY_RANK,
  MAINTENANCE_STATUS_LABELS,
  type MaintenanceOriginCandidate,
  type MaintenanceTicket,
  type MaintenanceTicketPriority,
  type MaintenanceTicketStatus,
  type StaffRosterRow,
} from './types'
import { MAINTENANCE_STATUS_ICON } from './statusIcons'

function isToday(iso: string): boolean {
  return iso.slice(0, 10) === new Date().toISOString().slice(0, 10)
}

// hk-pill only has CSS for the room-task status names -- reuse those for
// the three ticket statuses they map to, plus a dedicated "escalated" look
// (red, like a blocked/urgent state) for 'scalato'.
function statusPillClass(status: MaintenanceTicketStatus): string {
  if (status === 'segnalato') return 'to_clean'
  if (status === 'in_corso') return 'in_progress'
  if (status === 'scalato') return 'escalated'
  return 'cleaned'
}

function TicketStatusPillLabel({ status }: { status: MaintenanceTicketStatus }) {
  const Icon = MAINTENANCE_STATUS_ICON[status]
  return <><Icon size={12} /> {MAINTENANCE_STATUS_LABELS[status]}</>
}

interface ManutenzioneTabProps {
  propertyId: string
  canManage: boolean
}

export function ManutenzioneTab({ propertyId, canManage }: ManutenzioneTabProps) {
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([])
  const [roster, setRoster] = useState<StaffRosterRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [ticketModal, setTicketModal] = useState<MaintenanceTicket | 'new' | null>(null)
  const [confirmDialog, confirm] = useConfirm()
  // Mobile card view only -- collapsed by default (just title + pills),
  // expanded reveals note/escalation/assignment/actions. The table (desktop)
  // keeps showing everything inline, unaffected by this.
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextTickets, nextRoster] = await Promise.all([
        listMaintenanceTickets(supabase, propertyId),
        listStaffRoster(supabase, propertyId),
      ])
      setTickets(nextTickets)
      setRoster(nextRoster)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare i ticket di manutenzione.')
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  useEffect(() => { void load() }, [load])
  useEffect(() => subscribeToMaintenanceTickets(supabase, propertyId, () => void load()), [propertyId, load])

  const sortedTickets = useMemo(
    () => [...tickets].sort((a, b) => {
      // Escalated tickets are stuck on someone else (an outside company, a
      // parts order) and need a manager's attention regardless of their
      // original priority -- bubble them above everything else, open or not.
      const escalatedDiff = (b.status === 'scalato' ? 1 : 0) - (a.status === 'scalato' ? 1 : 0)
      if (escalatedDiff !== 0) return escalatedDiff
      const rankDiff = MAINTENANCE_PRIORITY_RANK[a.priority] - MAINTENANCE_PRIORITY_RANK[b.priority]
      if (rankDiff !== 0) return rankDiff
      return b.created_at.localeCompare(a.created_at)
    }),
    [tickets],
  )

  const stats = useMemo(() => ({
    aperti: tickets.filter((t) => t.status === 'segnalato').length,
    inCorso: tickets.filter((t) => t.status === 'in_corso').length,
    scalati: tickets.filter((t) => t.status === 'scalato').length,
    risoltiOggi: tickets.filter((t) => t.status === 'risolto' && t.resolved_at && isToday(t.resolved_at)).length,
  }), [tickets])

  async function withRowError(id: string, action: () => Promise<void>) {
    setRowError(null)
    setSavingId(id)
    try {
      await action()
    } catch (cause) {
      setRowError(cause instanceof Error ? cause.message : 'Operazione non riuscita.')
      await load()
    } finally {
      setSavingId(null)
    }
  }

  // Same "Completato" flag pattern as Transfer: one checkbox toggles the
  // binary risolto/non-risolto state directly, rather than a "Segna
  // risolto" button that only ever moves forward plus a separate undo icon
  // for the reverse. revertMaintenanceTicketStatus already does the right
  // thing when the ticket is currently risolto (back to in_corso, clearing
  // resolved_at) -- the only path this flag's unchecked click ever takes.
  async function onToggleResolved(ticket: MaintenanceTicket) {
    await withRowError(ticket.id, () =>
      ticket.status === 'risolto' ? revertMaintenanceTicketStatus(supabase, ticket) : resolveMaintenanceTicket(supabase, ticket.id),
    )
  }

  async function onDeleteTicket(ticket: MaintenanceTicket) {
    const confirmed = await confirm({
      title: 'Eliminare il ticket?',
      description: `"${ticket.title}" verrà eliminato.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    await withRowError(ticket.id, () => deleteMaintenanceTicket(supabase, ticket.id))
  }

  function renderTicketCard(ticket: MaintenanceTicket) {
    const disabled = savingId === ticket.id
    const expanded = expandedId === ticket.id
    return (
      <div key={ticket.id} className={`hk-card hk-stripe-${ticket.priority === 'urgente' ? 'alta' : ticket.priority}`}>
        <button type="button" className="hk-card-top" onClick={() => setExpandedId(expanded ? null : ticket.id)}>
          <div className="hk-card-id">
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>{ticket.room_number ?? ticket.area}</span>
            <span className="hk-card-title">{ticket.title}</span>
          </div>
          <div className="hk-card-pills">
            <span className={`hk-pill has-icon status-${statusPillClass(ticket.status)}`}><TicketStatusPillLabel status={ticket.status} /></span>
            <span className={`hk-pill priority-${ticket.priority}`}>{MAINTENANCE_PRIORITY_LABELS[ticket.priority]}</span>
            <span className="hk-card-chevron">{expanded ? '▾' : '▸'}</span>
          </div>
        </button>
        {expanded ? (
          <>
            {ticket.note ? <p className="hk-card-note">{ticket.note}</p> : null}
            {ticket.escalation_reason ? (
              <div className="hk-card-escalation">
                <div className="reason">{MAINTENANCE_ESCALATION_REASON_LABELS[ticket.escalation_reason]}</div>
                {ticket.escalation_detail ? <div className="detail">{ticket.escalation_detail}</div> : null}
                {ticket.escalation_next_step ? <div className="next"><strong>Prossimo passo:</strong> {ticket.escalation_next_step}</div> : null}
              </div>
            ) : null}
            <div className="hk-card-sub">
              <span>{ticket.origin_guest_request_id ? <><MapPin size={12} style={{ verticalAlign: -2 }} /> Room Request</> : 'Manuale'}</span>
              <button
                type="button"
                className={`flag-checkbox${ticket.status === 'risolto' ? ' is-checked' : ''}`}
                aria-pressed={ticket.status === 'risolto'}
                aria-label={ticket.status === 'risolto' ? 'Segnato come risolto' : 'Segna come risolto'}
                disabled={!canManage || disabled}
                onClick={() => void onToggleResolved(ticket)}
              >
                {ticket.status === 'risolto' ? <Check size={13} /> : null}
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              {canManage ? (
                <Select
                  id={`hk-maint-status-mobile-${ticket.id}`}
                  name="status"
                  value={ticket.status}
                  disabled={disabled}
                  triggerClassName={`dining-pill-select hk-pill has-icon status-${statusPillClass(ticket.status)}`}
                  onChange={(value) => void withRowError(ticket.id, () => setMaintenanceTicketStatus(supabase, ticket, value as MaintenanceTicketStatus))}
                >
                  {(Object.keys(MAINTENANCE_STATUS_LABELS) as MaintenanceTicketStatus[]).map((s) => (
                    <option key={s} value={s}><TicketStatusPillLabel status={s} /></option>
                  ))}
                </Select>
              ) : null}
              {canManage && ticket.status !== 'risolto' ? (
                <Select
                  id={`hk-maint-assignee-mobile-${ticket.id}`}
                  name="assignee"
                  value={ticket.assigned_staff_id ?? ''}
                  disabled={disabled}
                  onChange={(value) => void withRowError(ticket.id, () => assignMaintenanceTicket(supabase, ticket.id, value || null))}
                >
                  <option value="">— Assegna —</option>
                  {roster.filter((s) => s.department === 'maintenance' || s.department === 'porter').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              ) : !canManage ? (
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{roster.find((s) => s.id === ticket.assigned_staff_id)?.name ?? '—'}</span>
              ) : null}
            </div>
            {canManage ? (
              <div className="hk-card-manage">
                <button type="button" className="dining-activity-btn" title="Modifica ticket" aria-label="Modifica ticket" onClick={() => setTicketModal(ticket)}><Pencil size={15} /></button>
                <button type="button" className="dining-activity-btn" title="Elimina ticket" aria-label="Elimina ticket" onClick={() => void onDeleteTicket(ticket)}><Trash2 size={15} /></button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    )
  }

  function renderTicketCards() {
    return (
      <div className="hk-cards-mobile">
        {sortedTickets.map((ticket) => renderTicketCard(ticket))}
      </div>
    )
  }

  return (
    <div className="page-stack">
      <div className="hk-stat-row">
        <div className="hk-stat tone-amber"><span className="n">{stats.aperti}</span><span className="l">Aperti</span></div>
        <div className="hk-stat tone-accent"><span className="n">{stats.inCorso}</span><span className="l">In corso</span></div>
        <div className="hk-stat tone-red"><span className="n">{stats.scalati}</span><span className="l">Scalati</span></div>
        <div className="hk-stat tone-green"><span className="n">{stats.risoltiOggi}</span><span className="l">Risolti oggi</span></div>
      </div>

      <FullscreenableCard label="Ticket di manutenzione">
        <div className="dining-grid-toolbar">
          <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Ticket di manutenzione</h2>
          {canManage ? (
            <Button variant="primary" onClick={() => setTicketModal('new')}><Plus size={15} /> Nuovo ticket</Button>
          ) : null}
        </div>
        {error ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{error}</div> : null}
        {rowError ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{rowError}</div> : null}
        {loading ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>
        ) : tickets.length === 0 ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun ticket di manutenzione aperto.</p>
        ) : (
          <>
          {renderTicketCards()}
          <div className="hk-table-desktop">
          <div className="dining-grid-wrap">
            <table className="dining-dense">
              <thead>
                <tr>
                  <th>Camera / Area</th>
                  <th>Titolo</th>
                  <th>Priorità</th>
                  <th>Stato</th>
                  <th>Assegnato a</th>
                  <th>Origine</th>
                  <th>Risolto</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sortedTickets.map((ticket) => {
                  const disabled = savingId === ticket.id
                  return (
                    <tr key={ticket.id}>
                      <td>{ticket.room_number ?? ticket.area}</td>
                      <td style={{ whiteSpace: 'normal', maxWidth: 320 }}>
                        {ticket.title}
                        {ticket.note ? <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--muted)' }}>{ticket.note}</div> : null}
                        {ticket.escalation_reason ? (
                          <div style={{ marginTop: 4, padding: '6px 8px', borderRadius: 8, background: 'var(--red-bg)' }}>
                            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--red-ink)' }}>{MAINTENANCE_ESCALATION_REASON_LABELS[ticket.escalation_reason]}</div>
                            {ticket.escalation_detail ? <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--foreground)' }}>{ticket.escalation_detail}</div> : null}
                            {ticket.escalation_next_step ? (
                              <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--muted)' }}><strong>Prossimo passo:</strong> {ticket.escalation_next_step}</div>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td><span className={`hk-pill priority-${ticket.priority}`}>{MAINTENANCE_PRIORITY_LABELS[ticket.priority]}</span></td>
                      <td>
                        {canManage ? (
                          <Select
                            id={`hk-maint-status-${ticket.id}`}
                            name="status"
                            value={ticket.status}
                            disabled={disabled}
                            triggerClassName={`dining-pill-select hk-pill has-icon status-${statusPillClass(ticket.status)}`}
                            onChange={(value) => void withRowError(ticket.id, () => setMaintenanceTicketStatus(supabase, ticket, value as MaintenanceTicketStatus))}
                          >
                            {(Object.keys(MAINTENANCE_STATUS_LABELS) as MaintenanceTicketStatus[]).map((s) => (
                              <option key={s} value={s}><TicketStatusPillLabel status={s} /></option>
                            ))}
                          </Select>
                        ) : (
                          <span className={`hk-pill has-icon status-${statusPillClass(ticket.status)}`}><TicketStatusPillLabel status={ticket.status} /></span>
                        )}
                      </td>
                      <td>
                        {canManage && ticket.status !== 'risolto' ? (
                          <Select
                            id={`hk-maint-assignee-${ticket.id}`}
                            name="assignee"
                            value={ticket.assigned_staff_id ?? ''}
                            disabled={disabled}
                            onChange={(value) => void withRowError(ticket.id, () => assignMaintenanceTicket(supabase, ticket.id, value || null))}
                          >
                            <option value="">— Assegna —</option>
                            {roster.filter((s) => s.department === 'maintenance' || s.department === 'porter').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </Select>
                        ) : (
                          <span>{roster.find((s) => s.id === ticket.assigned_staff_id)?.name ?? '—'}</span>
                        )}
                      </td>
                      <td>
                        {ticket.origin_guest_request_id ? (
                          <span className="origin-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--muted)' }}>
                            <MapPin size={13} /> Da Room Request
                          </span>
                        ) : <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>Manuale</span>}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`flag-checkbox${ticket.status === 'risolto' ? ' is-checked' : ''}`}
                          aria-pressed={ticket.status === 'risolto'}
                          aria-label={ticket.status === 'risolto' ? 'Segnato come risolto' : 'Segna come risolto'}
                          disabled={!canManage || disabled}
                          onClick={() => void onToggleResolved(ticket)}
                        >
                          {ticket.status === 'risolto' ? <Check size={13} /> : null}
                        </button>
                      </td>
                      <td>
                        {canManage ? (
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                            <button type="button" className="dining-activity-btn" title="Modifica ticket" aria-label="Modifica ticket" onClick={() => setTicketModal(ticket)}><Pencil size={15} /></button>
                            <button type="button" className="dining-activity-btn" title="Elimina ticket" aria-label="Elimina ticket" onClick={() => void onDeleteTicket(ticket)}><Trash2 size={15} /></button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </div>
          </>
        )}
      </FullscreenableCard>

      {ticketModal ? (
        <MaintenanceTicketModal
          propertyId={propertyId}
          ticket={ticketModal === 'new' ? null : ticketModal}
          onClose={() => setTicketModal(null)}
          onSaved={() => { setTicketModal(null); void load() }}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}

interface MaintenanceTicketModalProps {
  propertyId: string
  ticket: MaintenanceTicket | null
  onClose: () => void
  onSaved: () => void
}

function MaintenanceTicketModal({ propertyId, ticket, onClose, onSaved }: MaintenanceTicketModalProps) {
  const [origins, setOrigins] = useState<MaintenanceOriginCandidate[]>([])
  const [originId, setOriginId] = useState(ticket?.origin_guest_request_id ?? '')
  const [roomNumber, setRoomNumber] = useState(ticket?.room_number ?? '')
  const [area, setArea] = useState(ticket?.area ?? '')
  const [title, setTitle] = useState(ticket?.title ?? '')
  const [priority, setPriority] = useState<MaintenanceTicketPriority>(ticket?.priority ?? 'media')
  const [note, setNote] = useState(ticket?.note ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Editing an existing ticket never needs the origin picker -- its link
    // (if any) was set once at creation and isn't meant to change here.
    if (ticket) return
    void listMaintenanceOriginCandidates(supabase, propertyId).then(setOrigins).catch(() => setOrigins([]))
  }, [propertyId, ticket])

  const selectedOrigin = origins.find((o) => o.id === originId) ?? null

  useEffect(() => {
    if (selectedOrigin) {
      setRoomNumber(selectedOrigin.room_number)
      setArea('')
      if (!title) setTitle(selectedOrigin.request_type_name ?? 'Richiesta manutenzione')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originId])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || (!roomNumber.trim() && !area.trim())) return
    setSubmitting(true)
    setError(null)
    try {
      const input = {
        room_number: roomNumber.trim() || null,
        area: area.trim() || null,
        title: title.trim(),
        priority,
        origin_guest_request_id: originId || null,
        note: note.trim(),
      }
      if (ticket) {
        await updateMaintenanceTicket(supabase, ticket.id, input)
      } else {
        await createMaintenanceTicket(supabase, propertyId, input)
      }
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Impossibile ${ticket ? 'salvare' : 'creare'} il ticket.`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      title={ticket ? 'Modifica ticket' : 'Nuovo ticket di manutenzione'}
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="hk-add-ticket-form" disabled={submitting || !title.trim() || (!roomNumber.trim() && !area.trim())}>{ticket ? 'Salva' : 'Crea ticket'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="hk-add-ticket-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        {origins.length > 0 ? (
          <label className="form-field"><span>Da richiesta ospite (opzionale)</span>
            <Select id="hk-ticket-origin" name="origin" value={originId} onChange={setOriginId}>
              <option value="">— Nessuna, ticket manuale —</option>
              {origins.map((o) => <option key={o.id} value={o.id}>{o.room_number} — {o.request_type_name ?? o.note ?? 'Richiesta'}</option>)}
            </Select>
          </label>
        ) : null}
        <div className="dining-field-grid">
          <label className="form-field"><span>Camera</span>
            <input name="room_number" maxLength={20} value={roomNumber} onChange={(e) => { setRoomNumber(e.target.value); if (e.target.value) setArea('') }} placeholder="es. 204" disabled={Boolean(selectedOrigin)} />
          </label>
          <label className="form-field"><span>Area (se non è una camera)</span>
            <input name="area" maxLength={80} value={area} onChange={(e) => { setArea(e.target.value); if (e.target.value) setRoomNumber('') }} placeholder="es. Hall" />
          </label>
        </div>
        <label className="form-field"><span>Titolo</span>
          <input name="title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="es. Rubinetto bagno che perde" />
        </label>
        <label className="form-field"><span>Priorità</span>
          <Select id="hk-ticket-priority" name="priority" value={priority} onChange={(v) => setPriority(v as MaintenanceTicketPriority)}>
            {(Object.keys(MAINTENANCE_PRIORITY_LABELS) as MaintenanceTicketPriority[]).map((p) => <option key={p} value={p}>{MAINTENANCE_PRIORITY_LABELS[p]}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Note</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} />
        </label>
        <AttachmentsSection propertyId={propertyId} entityType="maintenance_ticket" entityId={ticket?.id ?? null} />
      </form>
    </Modal>
  )
}
