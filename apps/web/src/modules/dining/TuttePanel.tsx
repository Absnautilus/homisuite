import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { History, Search } from 'lucide-react'
import { Button, DatePicker, useUndo } from '@homisuite/ui'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { EDITABLE_STATUSES } from './BookingDetailSlideOver'
import { updateReservation } from './api'
import { RestaurantField } from './RestaurantField'
import type { ConfirmationStatus, ReservationRequest, Restaurant } from './types'
import { CONFIRMATION_STATUS_LABELS, resolveRestaurantInput, resolveRestaurantName } from './types'
import { readableDiningError } from './readableDiningError'
import { todayIso } from './todayIso'

interface TuttePanelProps {
  reservations: ReservationRequest[]
  restaurants: Restaurant[]
  onOpenDetail: (reservationId: string) => void
  timezone: string
  canManage: boolean
  // Re-fetches the list after an inline edit -- the row itself has no
  // local optimistic state, same "just reload" pattern every other save
  // in Dining already uses.
  onChanged: () => Promise<void>
  // 'upcoming' (the "Tutte" tab) keeps today and everything after it,
  // earliest first -- "Archivio" keeps everything strictly before today,
  // most recent first by default. Same list, same component either way;
  // only the date-range half of the filter and the initial sort differ.
  mode: 'upcoming' | 'archive'
}

type SortCol = 'date' | 'time'

// A hotel running for months accumulates thousands of reservations; without
// a range or a cap, "Tutte" rendered every one of them in a single table on
// every load. Loaded a page at a time instead -- "Mostra altre" pulls in
// more of whatever the current filters already narrowed down to, not a
// server round-trip (the full list is already in memory from ReservationsTab).
const PAGE_SIZE = 50

export function TuttePanel({ reservations, restaurants, onOpenDetail, timezone, canManage, onChanged, mode }: TuttePanelProps) {
  const [rowError, setRowError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [restaurantFilter, setRestaurantFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [sort, setSort] = useState<{ col: SortCol; dir: 1 | -1 }>({ col: 'date', dir: mode === 'archive' ? -1 : 1 })
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const pushUndo = useUndo()

  const restaurantName = (reservation: ReservationRequest) => resolveRestaurantName(reservation, restaurants)
  const today = todayIso(timezone)

  const filteredSorted = useMemo(() => {
    const q = search.trim().toLowerCase()
    let filtered = reservations.filter((r) => {
      if (mode === 'upcoming' ? r.reservation_date < today : r.reservation_date >= today) return false
      if (restaurantFilter && r.restaurant_id !== restaurantFilter) return false
      if (statusFilter && r.confirmation_status !== statusFilter) return false
      if (dateFrom && r.reservation_date < dateFrom) return false
      if (dateTo && r.reservation_date > dateTo) return false
      if (q) {
        const haystack = [r.guest_name, r.room_number ?? '', r.booking_reference ?? '', restaurantName(r), r.special_requests ?? '', r.staff_notes ?? ''].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    filtered = filtered.slice().sort((a, b) => {
      const key = sort.col === 'date' ? a.reservation_date + a.reservation_time : a.reservation_time
      const keyB = sort.col === 'date' ? b.reservation_date + b.reservation_time : b.reservation_time
      return key < keyB ? -sort.dir : key > keyB ? sort.dir : 0
    })
    return filtered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservations, search, restaurantFilter, statusFilter, dateFrom, dateTo, sort, mode, today])

  // Narrowing the filters (or the underlying list itself) should always
  // re-show from the top of the newly filtered set, not keep whatever
  // deeper page count the previous, broader filter had reached.
  useEffect(() => { setVisibleCount(PAGE_SIZE) }, [search, restaurantFilter, statusFilter, dateFrom, dateTo])

  const rows = filteredSorted.slice(0, visibleCount)

  function toggleSort(col: SortCol) {
    setSort((current) => current.col === col ? { col, dir: current.dir === 1 ? -1 : 1 } : { col, dir: 1 })
  }

  async function save(id: string, changes: Parameters<typeof updateReservation>[2]) {
    // Generic undo for whatever subset of fields this particular cell just
    // changed: snapshot only those same keys from the row as it stood
    // before this call, so undo reverts exactly what changed and nothing
    // the person edited in some other cell meanwhile.
    const before = reservations.find((r) => r.id === id)
    const beforeRecord = before as unknown as Record<string, unknown>
    const previous = before
      ? (Object.fromEntries(Object.keys(changes).map((key) => [key, beforeRecord[key]])) as typeof changes)
      : null
    try {
      setRowError(null)
      await updateReservation(supabase, id, changes, changes.confirmation_status !== undefined ? before?.confirmation_status : undefined)
      await onChanged()
      if (previous) {
        pushUndo({
          message: 'Prenotazione aggiornata.',
          undo: async () => {
            await updateReservation(supabase, id, previous, changes.confirmation_status !== undefined ? changes.confirmation_status : undefined)
            await onChanged()
          },
        })
      }
    } catch (cause) {
      setRowError(readableDiningError(cause))
    }
  }

  return (
    <FullscreenableCard label="Tutte le prenotazioni">
      <div className="dining-grid-toolbar" data-tour="dining-filters">
        <div className="dining-search-box">
          <Search size={15} />
          <input type="search" placeholder="Cerca ospite, camera, ristorante…" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <Select id="tutte-restaurant" name="restaurant-filter" value={restaurantFilter} onChange={setRestaurantFilter}>
          <option value="">Tutti i ristoranti</option>
          {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
        <Select id="tutte-status" name="status-filter" value={statusFilter} onChange={setStatusFilter}>
          <option value="">Tutti gli stati</option>
          {Object.entries(CONFIRMATION_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <span className="dining-date-range-field"><small>Da</small><DatePicker value={dateFrom} onChange={setDateFrom} ariaLabel="Da data" /></span>
        <span className="dining-date-range-field"><small>A</small><DatePicker value={dateTo} onChange={setDateTo} ariaLabel="A data" /></span>
        {(dateFrom || dateTo) ? (
          <Button variant="secondary" size="sm" onClick={() => { setDateFrom(''); setDateTo('') }}>Azzera date</Button>
        ) : null}
      </div>
      {rowError ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{rowError}</div> : null}
      <div className="dining-grid-wrap">
        <table className="dining-dense">
          <thead>
            <tr>
              <th className={`sortable${sort.col === 'date' ? ' is-sorted' : ''}`} onClick={() => toggleSort('date')}>Data<span className="arrow">{sort.col === 'date' && sort.dir === -1 ? '▾' : '▴'}</span></th>
              <th className={`sortable${sort.col === 'time' ? ' is-sorted' : ''}`} onClick={() => toggleSort('time')}>Ora<span className="arrow">{sort.col === 'time' && sort.dir === -1 ? '▾' : '▴'}</span></th>
              <th>Camera</th><th>Ospite</th><th>N. prenotazione</th><th>Ristorante</th><th>Pax</th><th>Stato</th><th>Richieste</th><th>Note</th><th>Attività</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((reservation) => {
              const hasTags = reservation.guest_preference_tags.length > 0
              return (
                <tr
                  key={reservation.id}
                  className={reservation.confirmation_status === 'cancelled' ? 'dining-row-cancelled' : undefined}
                  onClick={() => onOpenDetail(reservation.id)}
                >
                  <td>{new Date(`${reservation.reservation_date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</td>
                  <td>{reservation.reservation_time.slice(0, 5)}</td>
                  <td>{reservation.room_number ?? '—'}</td>
                  <td>{reservation.guest_name}</td>
                  <td>
                    <InlineTextCell
                      value={reservation.booking_reference}
                      canEdit={canManage}
                      onSave={(next) => save(reservation.id, { booking_reference: next || null })}
                    />
                  </td>
                  <td>
                    <RestaurantInlineCell
                      reservation={reservation}
                      restaurants={restaurants}
                      canEdit={canManage}
                      onSave={(next) => save(reservation.id, next)}
                    />
                  </td>
                  <td>
                    <InlineTextCell
                      value={String(reservation.party_size)}
                      canEdit={canManage}
                      type="number"
                      onSave={(next) => {
                        const parsed = Number(next)
                        if (!Number.isInteger(parsed) || parsed < 1) return Promise.resolve()
                        return save(reservation.id, { party_size: parsed })
                      }}
                    />
                  </td>
                  <td onClick={(event) => canManage && event.stopPropagation()}>
                    {canManage ? (
                      <Select
                        id={`tutte-status-${reservation.id}`}
                        name="status"
                        value={reservation.confirmation_status}
                        onChange={(value) => void save(reservation.id, { confirmation_status: value as ConfirmationStatus })}
                        triggerClassName={`dining-pill-select status-${reservation.confirmation_status}`}
                      >
                        {(EDITABLE_STATUSES.includes(reservation.confirmation_status) ? EDITABLE_STATUSES : [reservation.confirmation_status, ...EDITABLE_STATUSES]).map((status) => (
                          <option key={status} value={status}>{CONFIRMATION_STATUS_LABELS[status]}</option>
                        ))}
                      </Select>
                    ) : (
                      <span className={`dining-pill status-${reservation.confirmation_status}`}>{CONFIRMATION_STATUS_LABELS[reservation.confirmation_status]}</span>
                    )}
                  </td>
                  <td>
                    {hasTags ? (
                      reservation.guest_preference_tags.join(', ')
                    ) : (
                      <InlineTextCell
                        value={reservation.special_requests}
                        canEdit={canManage}
                        onSave={(next) => save(reservation.id, { special_requests: next || null })}
                      />
                    )}
                  </td>
                  <td>
                    <InlineTextCell
                      value={reservation.staff_notes}
                      canEdit={canManage}
                      onSave={(next) => save(reservation.id, { staff_notes: next || null })}
                    />
                  </td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <button
                      type="button"
                      className="dining-activity-btn"
                      onClick={() => onOpenDetail(reservation.id)}
                      aria-label={`Attività della prenotazione di ${reservation.guest_name}`}
                      title="Attività"
                    >
                      <History size={16} />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="muted" style={{ padding: 24, textAlign: 'center' }}>Nessuna prenotazione trovata.</p> : null}
        {filteredSorted.length > rows.length ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '16px 20px' }}>
            <Button variant="secondary" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
              Mostra altre ({filteredSorted.length - rows.length} rimaste)
            </Button>
          </div>
        ) : null}
      </div>
    </FullscreenableCard>
  )
}

// A plain string by default; double-click to edit in place, Enter/blur
// saves, Escape discards. Double click (not single) so it reads as a
// distinct "edit this cell" gesture rather than colliding with a single
// click on the row, which opens the detail slide-over -- every interactive
// element in here still stops propagation, so neither the trigger nor the
// input itself ever re-triggers onOpenDetail.
function InlineTextCell({ value, canEdit, onSave, type = 'text' }: {
  value: string | null
  canEdit: boolean
  onSave: (next: string) => Promise<void>
  type?: 'text' | 'number'
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')
  const [saving, setSaving] = useState(false)

  if (!canEdit) return <>{value || '—'}</>

  async function commit() {
    setEditing(false)
    const trimmed = draft.trim()
    if (trimmed === (value ?? '')) return
    setSaving(true)
    try {
      await onSave(trimmed)
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        className="dining-inline-edit-trigger"
        title="Doppio click per modificare"
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => { event.stopPropagation(); setDraft(value ?? ''); setEditing(true) }}
        disabled={saving}
      >
        {value || <span className="muted">—</span>}
      </button>
    )
  }

  return (
    <input
      autoFocus
      type={type}
      className="dining-inline-edit-input"
      value={draft}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') { event.preventDefault(); void commit() }
        if (event.key === 'Escape') { setDraft(value ?? ''); setEditing(false) }
      }}
    />
  )
}

// Same double-click-to-edit shape as InlineTextCell, but editing swaps in
// RestaurantField (free text + this hotel's own list as suggestions)
// instead of a plain input, and commits through resolveRestaurantInput --
// the same name -> restaurant_id/custom_restaurant_name resolution
// CreateReservationModal's submit already applies.
function RestaurantInlineCell({ reservation, restaurants, canEdit, onSave }: {
  reservation: ReservationRequest
  restaurants: Restaurant[]
  canEdit: boolean
  onSave: (next: { restaurant_id: string | null; custom_restaurant_name: string | null }) => Promise<void>
}) {
  const currentName = reservation.restaurant_id
    ? (restaurants.find((r) => r.id === reservation.restaurant_id)?.name ?? '')
    : (reservation.custom_restaurant_name ?? '')
  const displayName = resolveRestaurantName(reservation, restaurants)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(currentName)
  const [saving, setSaving] = useState(false)

  if (!canEdit) return <>{displayName}</>

  async function commit() {
    setEditing(false)
    if (draft.trim() === currentName.trim()) return
    setSaving(true)
    try {
      await onSave(resolveRestaurantInput(draft, restaurants))
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        className="dining-inline-edit-trigger"
        title="Doppio click per modificare"
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => { event.stopPropagation(); setDraft(currentName); setEditing(true) }}
        disabled={saving}
      >
        {displayName}
      </button>
    )
  }

  return (
    <div onClick={(event) => event.stopPropagation()}>
      <RestaurantField
        id={`tutte-restaurant-${reservation.id}`}
        value={draft}
        onChange={setDraft}
        restaurants={restaurants}
        autoFocus
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); void commit() }
          if (event.key === 'Escape') { setDraft(currentName); setEditing(false) }
        }}
      />
    </div>
  )
}
