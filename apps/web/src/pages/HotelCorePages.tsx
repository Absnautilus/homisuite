import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button, DatePicker, Modal, ModuleNav, TimePicker, useRememberedState, useUndo } from '@homisuite/ui'
import { BookOpenText, BedDouble, CalendarCheck, ChevronDown, ChevronsRight, Copy, Eye, EyeOff, LogIn, LogOut, Mail, Pencil, Phone, Plug, Plus, Power, QrCode, Star, Trash2, Upload, Users, X } from 'lucide-react'
import { Select } from '../components/Select'
import { Switch } from '../components/Switch'
import { useConfirm } from '../components/ConfirmDialog'
import { FullscreenableCard } from '../components/FullscreenableCard'
import { GuestQrModal } from '../components/GuestQrModal'
import { PageState } from '../components/PageState'
import { supabase } from '../core/client'
import { GUEST_APP_URL } from '../core/guestAppUrl'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { parseOperaArrivals, operaDateToLocalValue } from '../lib/operaImport'
import { parseCsv, parseFlexibleDate } from '../lib/csvImport'
import { isoToZonedLocal, zonedLocalToIso } from '../lib/zonedDateTime'

// The Core SDK schema currently models only Core tables; the existing
// legacy rooms/stays tables and new bridge RPC are not yet in its type map.
// Keep this compatibility client local until schema types are regenerated.
const hotelDb = supabase as unknown as SupabaseClient

type Room = { id: string; room_number: string; active: boolean; zone?: string | null }
type ReservationStatus = 'upcoming' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show'
type Reservation = {
  id: string
  room_id: string | null
  guest_id: string | null
  stay_id: string | null
  guest_last_name: string
  confirmation_code: string
  arrival_date: string
  departure_date: string
  status: ReservationStatus
  source: string
  rooms: { room_number: string } | null
  guests: { email: string | null; phone: string | null } | null
  reservation_feedback: { rating: number } | null
}
type Stay = {
  id: string
  room_id: string
  guest_last_name: string
  check_in_at: string
  check_out_at: string
  status: 'active' | 'closed' | 'cancelled'
  rooms: { room_number: string } | null
}

function errorText(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String(error.code)
    if (code === '23P01') return 'La camera ha già un soggiorno attivo sovrapposto.'
    if (code === '42501') return 'Non hai i permessi per questa operazione.'
  }
  return error instanceof Error ? error.message : 'Operazione non riuscita.'
}

// "Local wall-clock string" (YYYY-MM-DDTHH:mm) <-> the separate date/time
// values DatePicker/TimePicker take -- same split/join shape Housekeeping's
// own Soggiorni already uses, and what operaDateToLocalValue below already
// produces.
function splitLocal(value: string): { date: string; time: string } {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value)
  return match ? { date: match[1]!, time: match[2]! } : { date: '', time: '' }
}
function joinLocal(date: string, time: string): string {
  return date ? `${date}T${time || '00:00'}` : ''
}

// Whether the current user holds `slug` on the active property -- used to
// decide what to render, not just what to allow: "If a user's permission
// allows reading but not editing, show a genuine read-only view; do not
// render buttons that will fail RLS" (docs/hotel-core-rooms-stays.md).
// Same shape as SmartInboxPage/ShiftPlannerPage's own runtime.hasPermission
// calls, just factored out since both pages below need exactly one slug.
function useCorePermission(slug: string): boolean {
  const runtime = useModuleRuntime()
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    let active = true
    setAllowed(false)
    if (!runtime.property) return
    void runtime.hasPermission(slug).then((value) => { if (active) setAllowed(value) })
    return () => { active = false }
  }, [runtime, runtime.property?.id, slug])
  return allowed
}

export function useCoreHotel() {
  const runtime = useModuleRuntime()
  const [hotelId, setHotelId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setHotelId(null)
    setError(null)
    setLoading(true)
    if (!runtime.property) { setLoading(false); return }
    // This Core RPC checks property permissions without guest_requests.
    void hotelDb.rpc('core_hotel_id_for_property', { p_property_id: runtime.property.id })
      .then(({ data, error: rpcError }) => {
        if (!active) return
        if (rpcError) setError(rpcError.message)
        else if (typeof data === 'string') setHotelId(data)
        else setError('La struttura non è collegata a un hotel Core o non hai i permessi necessari.')
        setLoading(false)
      })
    return () => { active = false }
  }, [runtime.property?.id])
  return { hotelId, error, loading }
}

// Renders ModuleNav the same way every other module does (Dining, Turni,
// Housekeeping): the suite's one shared top-nav-with-tabs component, not a
// bespoke row of links. `items`' values are real routes here, matched
// against the current URL rather than internal state -- same pattern
// Housekeeping's own EmbeddedNav uses to drive a ModuleNav with a router.
// Exported so TeamPage renders the exact same tab bar -- Team, Camere and
// Soggiorni are one section ("Struttura e Team") from the sidebar down,
// not three independently-headed pages that happen to link to each other.
export function useStructureNav() {
  const location = useLocation()
  const navigate = useNavigate()
  const items = [
    { value: '/team', label: 'Team', icon: <Users /> },
    { value: '/informazioni', label: 'Informazioni', icon: <BookOpenText /> },
    { value: '/settings/rooms', label: 'Camere', icon: <BedDouble /> },
    { value: '/settings/stays', label: 'Soggiorni', icon: <Power /> },
    { value: '/settings/reservations', label: 'Prenotazioni', icon: <CalendarCheck /> },
    { value: '/settings/pms', label: 'Integrazione PMS', icon: <Plug /> },
  ]
  const value = items.find((item) => location.pathname === item.value)?.value ?? '/team'
  return { items, value, onValueChange: (next: string) => navigate(next) }
}

type OperaDraft = { key: string; roomId: string; guestName: string; checkIn: string; checkOut: string; include: boolean }

function CoreOperaImport({ hotelId, rooms, timezone, onImported }: { hotelId: string; rooms: Room[]; timezone: string; onImported: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [drafts, setDrafts] = useState<OperaDraft[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function readFile(file: File | undefined) {
    if (!file) return
    setError(null); setResult(null)
    try {
      const parsed = parseOperaArrivals(await file.text())
      setWarnings(parsed.warnings)
      setDrafts(parsed.rows.map((row, i) => {
        const roomId = rooms.find((room) => room.active && room.room_number === row.roomNumber)?.id ?? ''
        return { key: String(i), roomId, guestName: row.guestName, checkIn: operaDateToLocalValue(row.arrivalDate, '15:00'), checkOut: operaDateToLocalValue(row.departureDate, '11:00'), include: Boolean(roomId) }
      }))
    } catch (cause) { setError(errorText(cause)) }
  }
  function update(key: string, patch: Partial<OperaDraft>) {
    setDrafts((current) => current.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  }
  async function importSelected() {
    setBusy(true); setError(null); setResult(null)
    let ok = 0; let failed = 0
    for (const draft of drafts.filter((d) => d.include)) {
      const checkInIso = zonedLocalToIso(draft.checkIn, timezone)
      const checkOutIso = zonedLocalToIso(draft.checkOut, timezone)
      const start = new Date(checkInIso)
      const end = new Date(checkOutIso)
      if (!draft.roomId || !draft.guestName.trim() || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) { failed++; continue }
      const response = await hotelDb.from('stays').insert({
        hotel_id: hotelId, room_id: draft.roomId, guest_last_name: draft.guestName.trim(),
        check_in_at: checkInIso, check_out_at: checkOutIso,
      })
      if (response.error) failed++
      else ok++
    }
    setBusy(false)
    setResult(`Importati: ${ok}. Non importati: ${failed}.`)
    if (ok) await onImported().catch((cause) => setError(errorText(cause)))
    setDrafts([])
  }

  return (
    <FullscreenableCard label="Importa soggiorni da Opera">
      <div
        className="section-heading split"
        style={{ cursor: 'pointer' }}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v) } }}
      >
        <div><h2>Importa soggiorni da Opera</h2><p>Carica un report arrivi Opera in formato testo delimitato. Controlla camere, ospiti e date prima di importare.</p></div>
        <ChevronDown size={18} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} aria-hidden="true" />
      </div>
      {open ? (
        <div style={{ padding: '0 20px 20px' }}>
          <input ref={fileInputRef} aria-label="Report Opera" type="file" accept=".txt,.csv,text/plain" hidden onChange={(e) => { void readFile(e.target.files?.[0]) }} />
          <Button variant="secondary" onClick={() => fileInputRef.current?.click()}><Upload size={15} /> Carica report</Button>
          {warnings.length > 0 ? <p className="muted" role="status" style={{ marginTop: 10 }}>{warnings.length} righe del report richiedono attenzione.</p> : null}
          {drafts.length > 0 ? (
            <div className="page-stack" style={{ marginTop: 14, gap: 10 }}>
              {drafts.map((d) => {
                const checkIn = splitLocal(d.checkIn)
                const checkOut = splitLocal(d.checkOut)
                return (
                  <div className="dining-field-grid" key={d.key} style={{ alignItems: 'end', padding: 12, border: '1px solid var(--line)', borderRadius: 'var(--r-sm)' }}>
                    <label className="form-field switch-field"><span>Importa</span><Switch checked={d.include} onChange={() => update(d.key, { include: !d.include })} aria-label={`Importa riga ${d.guestName}`} /></label>
                    <label className="form-field"><span>Camera</span>
                      <Select name={`opera-room-${d.key}`} value={d.roomId} onChange={(v) => update(d.key, { roomId: v })}>
                        <option value="">Non assegnata</option>
                        {rooms.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.room_number}</option>)}
                      </Select>
                    </label>
                    <label className="form-field"><span>Ospite</span><input value={d.guestName} onChange={(e) => update(d.key, { guestName: e.target.value })} /></label>
                    <label className="form-field"><span>Check-in</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <DatePicker value={checkIn.date} onChange={(v) => update(d.key, { checkIn: joinLocal(v, checkIn.time) })} ariaLabel="Data check-in" />
                        <TimePicker value={checkIn.time} onChange={(v) => update(d.key, { checkIn: joinLocal(checkIn.date, v) })} ariaLabel="Ora check-in" />
                      </div>
                    </label>
                    <label className="form-field"><span>Check-out</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <DatePicker value={checkOut.date} onChange={(v) => update(d.key, { checkOut: joinLocal(v, checkOut.time) })} ariaLabel="Data check-out" />
                        <TimePicker value={checkOut.time} onChange={(v) => update(d.key, { checkOut: joinLocal(checkOut.date, v) })} ariaLabel="Ora check-out" />
                      </div>
                    </label>
                  </div>
                )
              })}
              <Button variant="primary" disabled={busy || !drafts.some((d) => d.include)} onClick={() => { void importSelected() }} style={{ justifySelf: 'start' }}>
                {busy ? 'Importazione…' : 'Conferma importazione'}
              </Button>
            </div>
          ) : null}
          {result ? <p role="status" style={{ marginTop: 10 }}>{result}</p> : null}
          {error ? <p className="form-error" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </FullscreenableCard>
  )
}

export function CoreRoomsPage() {
  const runtime = useModuleRuntime()
  const nav = useStructureNav()
  const { hotelId, error: accessError, loading } = useCoreHotel()
  const canManage = useCorePermission('core.rooms.manage')
  const [rooms, setRooms] = useState<Room[]>([])
  const [number, setNumber] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDialog, confirm] = useConfirm()

  const reload = useCallback(async () => {
    if (!hotelId) return
    const result = await hotelDb.from('rooms').select('id,room_number,active,zone')
      .eq('hotel_id', hotelId).order('room_number')
    if (result.error) throw result.error
    setRooms(result.data ?? [])
  }, [hotelId])
  useEffect(() => {
    setRooms([])
    void reload().catch((cause) => setError(errorText(cause)))
  }, [reload])

  // So a room added/toggled/deleted from another device shows up here
  // without a manual refresh -- same invalidate-and-refetch shape Core
  // never had, only the legacy Housekeeping admin-api.ts did.
  useEffect(() => {
    if (!hotelId) return
    const channel = hotelDb
      .channel(`core-rooms-${hotelId}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `hotel_id=eq.${hotelId}` }, () => { void reload() })
      .subscribe()
    return () => { hotelDb.removeChannel(channel) }
  }, [hotelId, reload])

  async function addRoom(event: FormEvent) {
    event.preventDefault()
    if (!hotelId || !number.trim()) return
    setBusy(true); setError(null)
    try {
      const result = await hotelDb.from('rooms').insert({ hotel_id: hotelId, room_number: number.trim() })
      if (result.error) throw result.error
      setNumber('')
      await reload()
    } catch (cause) { setError(errorText(cause)) }
    finally { setBusy(false) }
  }

  async function deleteRoom(room: Room) {
    if (!hotelId) return
    const ok = await confirm({
      title: `Eliminare la camera ${room.room_number}?`,
      description: 'Le camere con soggiorni registrati verranno solo disattivate.',
      confirmLabel: 'Elimina',
    })
    if (!ok) return
    setError(null)
    try {
      const result = await hotelDb.from('rooms').delete().eq('hotel_id', hotelId).eq('id', room.id).select('id')
      if (result.error?.code === '23503') {
        const disabled = await hotelDb.from('rooms').update({ active: false }).eq('hotel_id', hotelId).eq('id', room.id).select('id').maybeSingle()
        if (disabled.error) throw disabled.error
        if (!disabled.data) throw new Error('Camera non aggiornata.')
      } else {
        if (result.error) throw result.error
        if (!result.data?.length) throw new Error('Camera non eliminata.')
      }
      await reload()
    } catch (cause) { setError(errorText(cause)) }
  }

  // housekeeping-ops UX proposal, phase 4: purely informational -- no
  // validation, no required format, blank clears it back to "no zone".
  async function updateZone(room: Room, zone: string) {
    const next = zone.trim() || null
    if (next === room.zone) return
    setError(null)
    try {
      const result = await hotelDb.from('rooms').update({ zone: next })
        .eq('hotel_id', hotelId!).eq('id', room.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Aggiornamento non applicato.')
      await reload()
    } catch (cause) { setError(errorText(cause)) }
  }

  async function toggleRoom(room: Room) {
    if (room.active) {
      const ok = await confirm({ title: `Disattivare la camera ${room.room_number}?`, confirmLabel: 'Disattiva' })
      if (!ok) return
    }
    setError(null)
    try {
      const result = await hotelDb.from('rooms').update({ active: !room.active })
        .eq('hotel_id', hotelId!).eq('id', room.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Aggiornamento non applicato.')
      await reload()
    } catch (cause) { setError(errorText(cause)) }
  }

  return (
    <div className="page-stack">
      <ModuleNav propertyName={runtime.property?.name ?? 'Struttura'} moduleName="Struttura e Team" items={nav.items} value={nav.value} onValueChange={nav.onValueChange} ariaLabel="Struttura e Team" />
      {loading ? <PageState kind="loading" title="Verifica accesso alla struttura…" /> : null}
      {accessError ? <PageState kind="error" title="Impossibile accedere a Struttura e Team." description={accessError} /> : null}
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      {hotelId ? (
        <FullscreenableCard label="Camere">
          <div className="section-heading split">
            <div><h2>Camere</h2><p>Inventario condiviso, indipendente dai moduli attivi. La zona è facoltativa: se la compili, l'app staff raggruppa le camere di oggi per zona invece che per piano.</p></div>
          </div>
          {canManage ? (
            <form onSubmit={(e) => { void addRoom(e) }} className="dining-field-grid" style={{ padding: '0 20px 16px', alignItems: 'end' }}>
              <label className="form-field"><span>Numero camera</span><input required value={number} onChange={(e) => setNumber(e.target.value)} /></label>
              <Button variant="primary" type="submit" disabled={busy} style={{ justifySelf: 'start' }}><Plus size={15} /> Aggiungi camera</Button>
            </form>
          ) : null}
          <div className="settings-list">
            {rooms.length === 0 ? <PageState kind="empty" icon={BedDouble} title="Nessuna camera configurata." /> : null}
            {rooms.map((room) => (
              <div key={room.id} className="settings-row settings-row-static">
                <span className="settings-row-main"><span className="settings-row-icon"><BedDouble size={17} /></span><span><strong>Camera {room.room_number}</strong><small>{room.active ? 'Attiva' : 'Disattivata'}</small></span></span>
                {canManage ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <label className="form-field" style={{ margin: 0 }}>
                      <input
                        key={room.id + (room.zone ?? '')}
                        defaultValue={room.zone ?? ''}
                        placeholder="Zona"
                        aria-label={`Zona della camera ${room.room_number}`}
                        style={{ width: 110 }}
                        onBlur={(e) => { void updateZone(room, e.target.value) }}
                      />
                    </label>
                    <Switch checked={room.active} onChange={() => { void toggleRoom(room) }} aria-label={`Attiva/disattiva camera ${room.room_number}`} />
                    <button className="row-action danger" type="button" onClick={() => { void deleteRoom(room) }} aria-label={`Elimina camera ${room.room_number}`} title="Elimina"><Trash2 size={15} /></button>
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </FullscreenableCard>
      ) : null}
      {confirmDialog}
    </div>
  )
}

export function CoreStaysPage() {
  const runtime = useModuleRuntime()
  const navigate = useNavigate()
  const nav = useStructureNav()
  const { hotelId, error: accessError, loading } = useCoreHotel()
  const canManage = useCorePermission('core.stays.manage')
  // Check-in/out are entered and shown in the PROPERTY's own timezone, not
  // the browser's -- a stay created from the front desk and one reviewed
  // remotely must read the same wall-clock time.
  const timezone = runtime.property?.timezone ?? 'UTC'
  const [rooms, setRooms] = useState<Room[]>([])
  const [stays, setStays] = useState<Stay[]>([])
  // Fase 2 step 2: the other direction of the Smart Inbox stay link --
  // stay_id -> conversation id, for whichever stays currently have one.
  // Best-effort: a property without Smart Inbox (or a role without
  // smart_inbox.view) simply never populates this, no error shown.
  const [conversationByStay, setConversationByStay] = useState<Record<string, string>>({})
  const [roomId, setRoomId] = useState('')
  const [guestName, setGuestName] = useState('')
  const [checkIn, setCheckIn] = useState('')
  const [checkOut, setCheckOut] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [revealedPins, setRevealedPins] = useState<Record<string, string>>({})
  // Remembers just the id, not the Stay object (which could be stale across
  // a remount) -- extending is re-derived from the freshly reloaded stays
  // list, and the effect below (re)populates the date field from it either
  // way, whether the modal was just opened or restored on return to the page.
  const [extendingId, setExtendingId] = useRememberedState<string | null>('coreStays.extendingId', null)
  const extending = stays.find((stay) => stay.id === extendingId) ?? null
  const [extendValue, setExtendValue] = useState('')
  const [extendError, setExtendError] = useState<string | null>(null)
  useEffect(() => {
    if (extending) {
      setExtendValue(isoToZonedLocal(extending.check_out_at, timezone))
      setExtendError(null)
    }
    // Only the id, deliberately -- a reload() while this modal is already
    // open (e.g. from an unrelated action elsewhere on the page) gives
    // `extending` a new object reference for the same stay, and that must
    // not clobber whatever the person has already typed into the field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extending?.id, timezone])
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const reload = useCallback(async () => {
    if (!hotelId) return
    const [roomsResult, staysResult] = await Promise.all([
      hotelDb.from('rooms').select('id,room_number,active').eq('hotel_id', hotelId).order('room_number'),
      hotelDb.from('stays').select('id,room_id,guest_last_name,check_in_at,check_out_at,status,rooms(room_number)')
        .eq('hotel_id', hotelId).eq('status', 'active').order('check_in_at', { ascending: false }),
    ])
    if (roomsResult.error) throw roomsResult.error
    if (staysResult.error) throw staysResult.error
    setRevealedPins({})
    setRooms(roomsResult.data ?? [])
    const nextStays = (staysResult.data ?? []).map((stay) => ({ ...stay, rooms: Array.isArray(stay.rooms) ? (stay.rooms[0] ?? null) : stay.rooms })) as Stay[]
    setStays(nextStays)

    const propertyId = runtime.property?.id
    if (propertyId && nextStays.length > 0) {
      const linked = await hotelDb
        .from('smart_inbox_conversations')
        .select('id, stay_id')
        .eq('property_id', propertyId)
        .in('stay_id', nextStays.map((stay) => stay.id))
      setConversationByStay(
        linked.error
          ? {}
          : Object.fromEntries((linked.data ?? []).map((row: { id: string; stay_id: string }) => [row.stay_id, row.id])),
      )
    } else {
      setConversationByStay({})
    }
  }, [hotelId, runtime.property?.id])
  useEffect(() => {
    setRooms([]); setStays([])
    void reload().catch((cause) => setError(errorText(cause)))
  }, [reload])

  // Same invalidate-and-refetch realtime the legacy Housekeeping stays-api.ts
  // already had (subscribeToStays) -- a check-in/out/cancel from another
  // device or from Housekeeping's own now-redirected pages shows up here
  // without a manual refresh.
  useEffect(() => {
    if (!hotelId) return
    const channel = hotelDb
      .channel(`core-stays-${hotelId}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stays', filter: `hotel_id=eq.${hotelId}` }, () => { void reload() })
      .subscribe()
    return () => { hotelDb.removeChannel(channel) }
  }, [hotelId, reload])

  async function togglePin(stay: Stay) {
    if (revealedPins[stay.id] !== undefined) {
      setRevealedPins((current) => {
        const next = { ...current }
        delete next[stay.id]
        return next
      })
      return
    }
    if (!hotelId) return
    setError(null)
    try {
      const result = await hotelDb.from('stays').select('guest_pin')
        .eq('hotel_id', hotelId).eq('id', stay.id).eq('status', 'active').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Soggiorno non disponibile.')
      const pin = String(result.data.guest_pin ?? '')
      setRevealedPins((current) => ({ ...current, [stay.id]: pin }))
    } catch (cause) { setError(errorText(cause)) }
  }

  async function addStay(event: FormEvent) {
    event.preventDefault()
    if (!hotelId || !roomId || !guestName.trim() || !checkIn || !checkOut) return
    const checkInIso = zonedLocalToIso(checkIn, timezone)
    const checkOutIso = zonedLocalToIso(checkOut, timezone)
    if (!Number.isFinite(new Date(checkInIso).getTime()) || !Number.isFinite(new Date(checkOutIso).getTime()) || new Date(checkOutIso) <= new Date(checkInIso)) {
      setError('Il check-out deve essere successivo al check-in.')
      return
    }
    setBusy(true); setError(null)
    try {
      const payload = {
        room_id: roomId, guest_last_name: guestName.trim(),
        check_in_at: checkInIso, check_out_at: checkOutIso,
      }
      const result = editingId
        ? await hotelDb.from('stays').update(payload).eq('hotel_id', hotelId).eq('id', editingId).eq('status', 'active').select('id').maybeSingle()
        : await hotelDb.from('stays').insert({ hotel_id: hotelId, ...payload }).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Operazione non applicata.')
      const wasCreate = !editingId
      const newStayId = result.data.id as string
      resetForm()
      await reload()
      // Undo for a brand-new stay is a real delete (no history yet to
      // preserve), same as legacy stays-api.ts's deleteStay -- not offered
      // for an edit, which already has its own "Annulla modifica" escape.
      if (wasCreate) {
        pushUndo({
          message: 'Soggiorno attivato.',
          undo: async () => {
            await hotelDb.from('stays').delete().eq('hotel_id', hotelId).eq('id', newStayId)
            await reload()
          },
        })
      }
    } catch (cause) { setError(errorText(cause)) }
    finally { setBusy(false) }
  }

  function editStay(stay: Stay) {
    setEditingId(stay.id)
    setRoomId(stay.room_id)
    setGuestName(stay.guest_last_name)
    setCheckIn(isoToZonedLocal(stay.check_in_at, timezone))
    setCheckOut(isoToZonedLocal(stay.check_out_at, timezone))
    setError(null)
  }

  function resetForm() {
    setEditingId(null)
    setRoomId('')
    setGuestName('')
    setCheckIn('')
    setCheckOut('')
  }

  function openExtend(stay: Stay) {
    setExtendingId(stay.id)
  }

  async function confirmExtend() {
    if (!extending || !hotelId) return
    const nextIso = zonedLocalToIso(extendValue, timezone)
    const next = new Date(nextIso)
    if (!extendValue || Number.isNaN(next.getTime()) || next <= new Date(extending.check_out_at)) {
      setExtendError('La nuova data di check-out deve essere successiva a quella attuale.')
      return
    }
    try {
      const result = await hotelDb.from('stays').update({ check_out_at: nextIso })
        .eq('hotel_id', hotelId).eq('id', extending.id).eq('status', 'active').select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Estensione non applicata.')
      setExtendingId(null)
      await reload()
    } catch (cause) { setExtendError(errorText(cause)) }
  }

  async function changeStatus(stay: Stay, status: 'closed' | 'cancelled') {
    if (!hotelId) return
    const ok = await confirm({
      title: status === 'closed' ? 'Confermare il check-out?' : 'Annullare il soggiorno?',
      confirmLabel: status === 'closed' ? 'Check-out' : 'Annulla soggiorno',
    })
    if (!ok) return
    setError(null)
    const previousCheckOut = stay.check_out_at
    try {
      const result = await hotelDb.from('stays')
        .update(status === 'closed' ? { status, check_out_at: new Date().toISOString() } : { status })
        .eq('hotel_id', hotelId).eq('id', stay.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Aggiornamento non applicato.')
      await reload()
      // Undo is a status flip back to 'active' (nothing was deleted), same
      // as legacy stays-api.ts's restoreStay -- for a check-out-now it must
      // also put check_out_at back, since that update touched both fields
      // and restoreStay alone only ever handled the status half.
      pushUndo({
        message: status === 'closed' ? 'Check-out effettuato.' : 'Soggiorno annullato.',
        undo: async () => {
          await hotelDb.from('stays')
            .update(status === 'closed' ? { status: 'active', check_out_at: previousCheckOut } : { status: 'active' })
            .eq('hotel_id', hotelId).eq('id', stay.id)
          await reload()
        },
      })
    } catch (cause) { setError(errorText(cause)) }
  }

  const checkInSplit = splitLocal(checkIn)
  const checkOutSplit = splitLocal(checkOut)
  const extendSplit = splitLocal(extendValue)

  return (
    <div className="page-stack">
      <ModuleNav propertyName={runtime.property?.name ?? 'Struttura'} moduleName="Struttura e Team" items={nav.items} value={nav.value} onValueChange={nav.onValueChange} ariaLabel="Struttura e Team" />
      {loading ? <PageState kind="loading" title="Verifica accesso alla struttura…" /> : null}
      {accessError ? <PageState kind="error" title="Impossibile accedere a Struttura e Team." description={accessError} /> : null}
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      {hotelId ? (
        <>
          {canManage ? <CoreOperaImport hotelId={hotelId} rooms={rooms} timezone={timezone} onImported={reload} /> : null}
          {canManage ? (
            <section className="shell-card">
              <div className="section-heading split">
                <div><h2>{editingId ? 'Modifica soggiorno' : 'Attiva soggiorno'}</h2><p>Gestione condivisa dei soggiorni, anche senza Room Request.</p></div>
              </div>
              <form onSubmit={(e) => { void addStay(e) }} className="dining-field-grid" style={{ padding: '0 20px 20px', alignItems: 'end' }}>
                <label className="form-field"><span>Camera</span>
                  <Select name="stay-room" value={roomId} onChange={setRoomId} required>
                    <option value="">Seleziona camera</option>
                    {rooms.filter((room) => room.active || room.id === roomId).map((room) => <option key={room.id} value={room.id}>{room.room_number}</option>)}
                  </Select>
                </label>
                <label className="form-field"><span>Cognome ospite</span><input required value={guestName} onChange={(e) => setGuestName(e.target.value)} /></label>
                <label className="form-field"><span>Check-in</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <DatePicker value={checkInSplit.date} onChange={(v) => setCheckIn(joinLocal(v, checkInSplit.time))} ariaLabel="Data check-in" />
                    <TimePicker value={checkInSplit.time} onChange={(v) => setCheckIn(joinLocal(checkInSplit.date, v))} ariaLabel="Ora check-in" />
                  </div>
                </label>
                <label className="form-field"><span>Check-out</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <DatePicker value={checkOutSplit.date} onChange={(v) => setCheckOut(joinLocal(v, checkOutSplit.time))} ariaLabel="Data check-out" />
                    <TimePicker value={checkOutSplit.time} onChange={(v) => setCheckOut(joinLocal(checkOutSplit.date, v))} ariaLabel="Ora check-out" />
                  </div>
                </label>
                <div className="span2" style={{ display: 'flex', gap: 10 }}>
                  <Button variant="primary" type="submit" disabled={busy}>{editingId ? 'Salva soggiorno' : 'Attiva soggiorno'}</Button>
                  {editingId ? <Button variant="secondary" type="button" onClick={resetForm}>Annulla modifica</Button> : null}
                </div>
              </form>
            </section>
          ) : null}
          <FullscreenableCard label="Soggiorni attivi">
            <div className="section-heading split"><div><h2>Soggiorni attivi</h2></div></div>
            <div className="settings-list">
              {stays.length === 0 ? <PageState kind="empty" title="Nessun soggiorno attivo." /> : null}
              {stays.map((stay) => (
                <div key={stay.id} className="settings-row settings-row-static" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: 10 }}>
                  <span className="settings-row-main">
                    <span><strong>Camera {stay.rooms?.room_number ?? '—'} · {stay.guest_last_name}</strong>
                      <small>{new Date(stay.check_in_at).toLocaleString('it-IT', { timeZone: timezone })} – {new Date(stay.check_out_at).toLocaleString('it-IT', { timeZone: timezone })}</small>
                      <small style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        PIN ospite: <span style={{ fontFamily: 'var(--mono)' }}>{revealedPins[stay.id] ?? '••••'}</span>
                        <button className="row-action" type="button" onClick={() => { void togglePin(stay) }} aria-label={revealedPins[stay.id] !== undefined ? 'Nascondi PIN' : 'Mostra PIN'} title={revealedPins[stay.id] !== undefined ? 'Nascondi PIN' : 'Mostra PIN'}>
                          {revealedPins[stay.id] !== undefined ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </small>
                    </span>
                  </span>
                  {conversationByStay[stay.id] ? (
                    <button
                      className="row-action"
                      type="button"
                      onClick={() => navigate(`/smart-inbox?thread=${conversationByStay[stay.id]}`)}
                      aria-label={`Vedi la conversazione Smart Inbox di ${stay.guest_last_name}`}
                      title="Vedi in Smart Inbox"
                    >
                      <Mail size={15} />
                    </button>
                  ) : null}
                  {canManage ? (
                    <span style={{ display: 'flex', gap: 2 }}>
                      <button className="row-action" type="button" onClick={() => editStay(stay)} aria-label={`Modifica soggiorno di ${stay.guest_last_name}`} title="Modifica"><Pencil size={15} /></button>
                      <button className="row-action" type="button" onClick={() => openExtend(stay)} aria-label={`Estendi soggiorno di ${stay.guest_last_name}`} title="Estendi"><ChevronsRight size={15} /></button>
                      <button className="row-action" type="button" onClick={() => { void changeStatus(stay, 'closed') }} aria-label={`Check-out per ${stay.guest_last_name}`} title="Check-out"><LogOut size={15} /></button>
                      <button className="row-action danger" type="button" onClick={() => { void changeStatus(stay, 'cancelled') }} aria-label={`Annulla soggiorno di ${stay.guest_last_name}`} title="Annulla"><Power size={15} /></button>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </FullscreenableCard>
        </>
      ) : null}
      <Modal
        open={Boolean(extending)}
        title={extending ? `Estendi il soggiorno — Camera ${extending.rooms?.room_number ?? ''}` : 'Estendi soggiorno'}
        description="Imposta la nuova data e ora di check-out."
        onClose={() => setExtendingId(null)}
        footer={<><Button variant="secondary" onClick={() => setExtendingId(null)}>Annulla</Button><Button variant="primary" onClick={() => { void confirmExtend() }}>Salva</Button></>}
      >
        <div className="modal-form">
          <label className="form-field"><span>Nuovo check-out</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <DatePicker value={extendSplit.date} onChange={(v) => setExtendValue(joinLocal(v, extendSplit.time))} ariaLabel="Nuova data check-out" />
              <TimePicker value={extendSplit.time} onChange={(v) => setExtendValue(joinLocal(extendSplit.date, v))} ariaLabel="Nuova ora check-out" />
            </div>
          </label>
          {extendError ? <p className="form-error" role="alert">{extendError}</p> : null}
        </div>
      </Modal>
      {confirmDialog}
    </div>
  )
}

// Step 2 of docs/guest-lifecycle.md: a Core-visible reservations list, plus
// file import, built on reservations/guests (step 1). Step 3 (below) adds
// the check-in transition and manual check-out; automatic closure at
// departure_date runs server-side (auto_close_departed_stays, cron).

const RESERVATION_STATUS_LABEL: Record<ReservationStatus, string> = {
  upcoming: 'In arrivo',
  checked_in: 'In casa',
  checked_out: 'Partito',
  cancelled: 'Annullata',
  no_show: 'No-show',
}

const RESERVATION_SOURCE_LABEL: Record<string, string> = {
  manual: 'Manuale',
  opera: 'Opera',
  file_import: 'File',
  email_import: 'Email',
}

const RESERVATION_SELECT = '*, rooms(room_number), guests(email, phone), reservation_feedback(rating)'

// Reservations don't have Opera's fixed PIN/QR concept yet (that's step 4's
// personal guest link) -- this is just a short, unique-enough reference
// code for the row itself, same role a PMS confirmation number plays.
function randomConfirmationCode(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

type ImportColumn = 'room_number' | 'guest_last_name' | 'arrival_date' | 'departure_date' | 'confirmation_code' | 'email' | 'phone'

const IMPORT_COLUMNS: { key: ImportColumn; label: string; required: boolean }[] = [
  { key: 'guest_last_name', label: 'Cognome ospite', required: true },
  { key: 'arrival_date', label: 'Data arrivo', required: true },
  { key: 'departure_date', label: 'Data partenza', required: true },
  { key: 'room_number', label: 'Numero camera', required: false },
  { key: 'confirmation_code', label: 'Codice prenotazione', required: false },
  { key: 'email', label: 'Email', required: false },
  { key: 'phone', label: 'Telefono', required: false },
]

type ImportDraft = {
  key: string
  roomNumber: string
  guestLastName: string
  arrivalDate: string
  departureDate: string
  confirmationCode: string
  email: string
  phone: string
  include: boolean
  error: string | null
}

function CoreReservationsImport({ hotelId, rooms, onImported }: { hotelId: string; rooms: Room[]; onImported: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [headers, setHeaders] = useState<string[]>([])
  const [mapping, setMapping] = useState<Record<ImportColumn, string>>({
    room_number: '', guest_last_name: '', arrival_date: '', departure_date: '', confirmation_code: '', email: '', phone: '',
  })
  const [rawRows, setRawRows] = useState<string[][]>([])
  const [drafts, setDrafts] = useState<ImportDraft[]>([])
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function readFile(file: File | undefined) {
    if (!file) return
    setError(null); setResult(null); setDrafts([])
    try {
      const { headers: parsedHeaders, rows } = parseCsv(await file.text())
      if (parsedHeaders.length === 0 || rows.length === 0) throw new Error('File vuoto o non riconosciuto.')
      setHeaders(parsedHeaders)
      setRawRows(rows)
      // Best-effort guess by header name, so the common case (headers named
      // like the fields themselves, in it/en) needs no manual mapping at
      // all -- the person only has to fix what guessing gets wrong.
      const guess = (label: string) => parsedHeaders.find((h) => h.trim().toLowerCase().includes(label)) ?? ''
      setMapping({
        room_number: guess('camera') || guess('room'),
        guest_last_name: guess('cognome') || guess('surname') || guess('guest') || guess('nome'),
        arrival_date: guess('arriv') || guess('check-in') || guess('checkin'),
        departure_date: guess('parten') || guess('depart') || guess('check-out') || guess('checkout'),
        confirmation_code: guess('codice') || guess('confirmation') || guess('booking'),
        email: guess('email') || guess('mail'),
        phone: guess('telefono') || guess('phone'),
      })
    } catch (cause) { setError(errorText(cause)) }
  }

  function buildDrafts() {
    const col = (key: ImportColumn): number => headers.indexOf(mapping[key])
    const idx = {
      room_number: col('room_number'), guest_last_name: col('guest_last_name'),
      arrival_date: col('arrival_date'), departure_date: col('departure_date'),
      confirmation_code: col('confirmation_code'), email: col('email'), phone: col('phone'),
    }
    setDrafts(rawRows.map((row, i) => {
      const guestLastName = idx.guest_last_name >= 0 ? (row[idx.guest_last_name] ?? '').trim() : ''
      const arrivalDate = idx.arrival_date >= 0 ? parseFlexibleDate(row[idx.arrival_date] ?? '') : ''
      const departureDate = idx.departure_date >= 0 ? parseFlexibleDate(row[idx.departure_date] ?? '') : ''
      const roomNumber = idx.room_number >= 0 ? (row[idx.room_number] ?? '').trim() : ''
      let rowError: string | null = null
      if (!guestLastName) rowError = 'Cognome mancante'
      else if (!arrivalDate || !departureDate) rowError = 'Data non riconosciuta'
      else if (departureDate <= arrivalDate) rowError = 'La partenza deve essere dopo l\u2019arrivo'
      return {
        key: String(i),
        roomNumber,
        guestLastName,
        arrivalDate,
        departureDate,
        confirmationCode: idx.confirmation_code >= 0 ? (row[idx.confirmation_code] ?? '').trim() : '',
        email: idx.email >= 0 ? (row[idx.email] ?? '').trim() : '',
        phone: idx.phone >= 0 ? (row[idx.phone] ?? '').trim() : '',
        include: !rowError,
        error: rowError,
      }
    }))
  }

  function update(key: string, patch: Partial<ImportDraft>) {
    setDrafts((current) => current.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  }

  async function importSelected() {
    setBusy(true); setError(null); setResult(null)
    let ok = 0; let failed = 0
    for (const draft of drafts.filter((d) => d.include)) {
      try {
        let guestId: string | null = null
        if (draft.email || draft.phone) {
          const guestResult = await hotelDb.from('guests').insert({
            hotel_id: hotelId, full_name: draft.guestLastName,
            email: draft.email || null, phone: draft.phone || null,
          }).select('id').single()
          if (guestResult.error) throw guestResult.error
          guestId = guestResult.data.id as string
        }
        const roomId = rooms.find((r) => r.active && r.room_number === draft.roomNumber)?.id ?? null
        const reservationResult = await hotelDb.from('reservations').insert({
          hotel_id: hotelId, room_id: roomId, guest_id: guestId,
          guest_last_name: draft.guestLastName,
          confirmation_code: draft.confirmationCode || randomConfirmationCode(),
          arrival_date: draft.arrivalDate, departure_date: draft.departureDate,
          source: 'file_import',
        })
        if (reservationResult.error) throw reservationResult.error
        ok++
      } catch { failed++ }
    }
    setBusy(false)
    setResult(`Importate: ${ok}. Non importate: ${failed}.`)
    if (ok) await onImported().catch((cause) => setError(errorText(cause)))
    setDrafts([])
    setRawRows([])
  }

  return (
    <FullscreenableCard label="Importa prenotazioni da file">
      <div
        className="section-heading split"
        style={{ cursor: 'pointer' }}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v) } }}
      >
        <div><h2>Importa prenotazioni da file</h2><p>Carica un file CSV esportato dal PMS (lista arrivi o ospiti in casa). Le colonne vanno abbinate una volta sola.</p></div>
        <ChevronDown size={18} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} aria-hidden="true" />
      </div>
      {open ? (
        <div style={{ padding: '0 20px 20px' }}>
          <input ref={fileInputRef} aria-label="File prenotazioni" type="file" accept=".csv,text/csv" hidden onChange={(e) => { void readFile(e.target.files?.[0]) }} />
          <Button variant="secondary" onClick={() => fileInputRef.current?.click()}><Upload size={15} /> Carica file CSV</Button>

          {headers.length > 0 && drafts.length === 0 ? (
            <div className="page-stack" style={{ marginTop: 14, gap: 10 }}>
              <p className="muted">Abbina le colonne del file ai campi della prenotazione.</p>
              <div className="dining-field-grid">
                {IMPORT_COLUMNS.map((col) => (
                  <label className="form-field" key={col.key}>
                    <span>{col.label}{col.required ? ' *' : ''}</span>
                    <Select name={`map-${col.key}`} value={mapping[col.key]} onChange={(v) => setMapping((m) => ({ ...m, [col.key]: v }))}>
                      <option value="">{col.required ? 'Seleziona colonna' : 'Nessuna'}</option>
                      {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                    </Select>
                  </label>
                ))}
              </div>
              <Button
                variant="primary"
                disabled={!mapping.guest_last_name || !mapping.arrival_date || !mapping.departure_date}
                onClick={buildDrafts}
                style={{ justifySelf: 'start' }}
              >
                Anteprima
              </Button>
            </div>
          ) : null}

          {drafts.length > 0 ? (
            <div className="page-stack" style={{ marginTop: 14, gap: 10 }}>
              <p className="muted">{drafts.filter((d) => d.include).length} di {drafts.length} righe pronte per l'importazione.</p>
              {drafts.map((d) => (
                <div className="dining-field-grid" key={d.key} style={{ alignItems: 'end', padding: 12, border: '1px solid var(--line)', borderRadius: 'var(--r-sm)' }}>
                  <label className="form-field switch-field"><span>Importa</span><Switch checked={d.include} onChange={() => update(d.key, { include: !d.include })} aria-label={`Importa riga ${d.guestLastName || d.key}`} /></label>
                  <label className="form-field"><span>Camera</span><input value={d.roomNumber} onChange={(e) => update(d.key, { roomNumber: e.target.value })} /></label>
                  <label className="form-field"><span>Cognome</span><input value={d.guestLastName} onChange={(e) => update(d.key, { guestLastName: e.target.value })} /></label>
                  <label className="form-field"><span>Arrivo</span><DatePicker value={d.arrivalDate} onChange={(v) => update(d.key, { arrivalDate: v })} ariaLabel="Data arrivo" /></label>
                  <label className="form-field"><span>Partenza</span><DatePicker value={d.departureDate} onChange={(v) => update(d.key, { departureDate: v })} ariaLabel="Data partenza" /></label>
                  {d.error ? <p className="form-error">{d.error}</p> : null}
                </div>
              ))}
              <Button variant="primary" disabled={busy || !drafts.some((d) => d.include)} onClick={() => { void importSelected() }} style={{ justifySelf: 'start' }}>
                {busy ? 'Importazione…' : 'Conferma importazione'}
              </Button>
            </div>
          ) : null}
          {result ? <p role="status" style={{ marginTop: 10 }}>{result}</p> : null}
          {error ? <p className="form-error" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </FullscreenableCard>
  )
}

export function CoreReservationsPage() {
  const runtime = useModuleRuntime()
  const timezone = runtime.property?.timezone ?? 'UTC'
  const defaultCheckOutTime = typeof runtime.property?.settings.checkOutTime === 'string' ? runtime.property.settings.checkOutTime : '11:00'
  const nav = useStructureNav()
  const { hotelId, error: accessError, loading } = useCoreHotel()
  const canManage = useCorePermission('core.reservations.manage')
  const [rooms, setRooms] = useState<Room[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [statusFilter, setStatusFilter] = useState<'active' | 'all'>('active')
  const [roomId, setRoomId] = useState('')
  const [guestLastName, setGuestLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [arrivalDate, setArrivalDate] = useState('')
  const [departureDate, setDepartureDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null)
  const [qrReservation, setQrReservation] = useState<{ id: string; link: string } | null>(null)

  const reload = useCallback(async () => {
    if (!hotelId) return
    const [roomsResult, reservationsResult] = await Promise.all([
      hotelDb.from('rooms').select('id,room_number,active').eq('hotel_id', hotelId).order('room_number'),
      hotelDb.from('reservations').select(RESERVATION_SELECT).eq('hotel_id', hotelId).order('arrival_date', { ascending: true }),
    ])
    if (roomsResult.error) throw roomsResult.error
    if (reservationsResult.error) throw reservationsResult.error
    setRooms(roomsResult.data ?? [])
    setReservations((reservationsResult.data ?? []).map((r) => ({
      ...r,
      rooms: Array.isArray(r.rooms) ? (r.rooms[0] ?? null) : r.rooms,
      guests: Array.isArray(r.guests) ? (r.guests[0] ?? null) : r.guests,
      reservation_feedback: Array.isArray(r.reservation_feedback) ? (r.reservation_feedback[0] ?? null) : r.reservation_feedback,
    })) as Reservation[])
  }, [hotelId])
  useEffect(() => {
    setRooms([]); setReservations([])
    void reload().catch((cause) => setError(errorText(cause)))
  }, [reload])

  // Same invalidate-and-refetch realtime CoreRoomsPage/CoreStaysPage already
  // use -- a reservation created/changed from another device, or by the
  // file import above, shows up here without a manual refresh.
  useEffect(() => {
    if (!hotelId) return
    const channel = hotelDb
      .channel(`core-reservations-${hotelId}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations', filter: `hotel_id=eq.${hotelId}` }, () => { void reload() })
      .subscribe()
    return () => { hotelDb.removeChannel(channel) }
  }, [hotelId, reload])

  async function addReservation(event: FormEvent) {
    event.preventDefault()
    if (!hotelId || !guestLastName.trim() || !arrivalDate || !departureDate) return
    if (departureDate <= arrivalDate) { setError('La partenza deve essere successiva all\u2019arrivo.'); return }
    setBusy(true); setError(null)
    try {
      let guestId: string | null = null
      if (email.trim() || phone.trim()) {
        const guestResult = await hotelDb.from('guests').insert({
          hotel_id: hotelId, full_name: guestLastName.trim(),
          email: email.trim() || null, phone: phone.trim() || null,
        }).select('id').single()
        if (guestResult.error) throw guestResult.error
        guestId = guestResult.data.id as string
      }
      const result = await hotelDb.from('reservations').insert({
        hotel_id: hotelId, room_id: roomId || null, guest_id: guestId,
        guest_last_name: guestLastName.trim(),
        confirmation_code: randomConfirmationCode(),
        arrival_date: arrivalDate, departure_date: departureDate,
        source: 'manual',
      }).select('id').single()
      if (result.error) throw result.error
      const newId = result.data.id as string
      resetForm()
      await reload()
      // Undo for a brand-new reservation is a real delete (no history yet
      // to preserve), same shape CoreStaysPage's own addStay undo uses.
      pushUndo({
        message: 'Prenotazione creata.',
        undo: async () => {
          await hotelDb.from('reservations').delete().eq('hotel_id', hotelId).eq('id', newId)
          await reload()
        },
      })
    } catch (cause) { setError(errorText(cause)) }
    finally { setBusy(false) }
  }

  function resetForm() {
    setRoomId(''); setGuestLastName(''); setEmail(''); setPhone(''); setArrivalDate(''); setDepartureDate('')
  }

  async function changeStatus(reservation: Reservation, status: 'cancelled' | 'no_show') {
    if (!hotelId) return
    const ok = await confirm({
      title: status === 'cancelled' ? 'Annullare la prenotazione?' : 'Segnare come no-show?',
      confirmLabel: status === 'cancelled' ? 'Annulla prenotazione' : 'Segna no-show',
    })
    if (!ok) return
    setError(null)
    try {
      const result = await hotelDb.from('reservations').update({ status }).eq('hotel_id', hotelId).eq('id', reservation.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Aggiornamento non applicato.')
      await reload()
      pushUndo({
        message: status === 'cancelled' ? 'Prenotazione annullata.' : 'Segnata come no-show.',
        undo: async () => {
          await hotelDb.from('reservations').update({ status: 'upcoming' }).eq('hotel_id', hotelId).eq('id', reservation.id)
          await reload()
        },
      })
    } catch (cause) { setError(errorText(cause)) }
  }

  // docs/guest-lifecycle.md step 4: one personal link, used throughout
  // pre/in/post. Always mints a fresh token (same "one button, done" idiom
  // as GuestLinkRow's own copy action) -- replaces any previous link for
  // this reservation, so a resent link is also an easy way to invalidate
  // an older one the guest may have shared by mistake.
  async function mintGuestLink(reservation: Reservation): Promise<string | null> {
    if (!GUEST_APP_URL) return null
    setError(null)
    try {
      const result = await hotelDb.rpc('create_reservation_guest_link', { p_reservation_id: reservation.id })
      if (result.error) throw result.error
      return `${GUEST_APP_URL}/prenotazione/${result.data as string}`
    } catch (cause) { setError(errorText(cause)); return null }
  }

  async function copyGuestLink(reservation: Reservation) {
    const link = await mintGuestLink(reservation)
    if (!link) return
    await navigator.clipboard.writeText(link)
    setCopiedLinkId(reservation.id)
    setTimeout(() => setCopiedLinkId((current) => (current === reservation.id ? null : current)), 1500)
  }

  async function openGuestLinkQr(reservation: Reservation) {
    const link = await mintGuestLink(reservation)
    if (!link) return
    setQrReservation({ id: reservation.id, link })
  }

  async function assignRoom(reservation: Reservation, newRoomId: string) {
    if (!hotelId) return
    setError(null)
    try {
      const result = await hotelDb.from('reservations').update({ room_id: newRoomId || null })
        .eq('hotel_id', hotelId).eq('id', reservation.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Assegnazione non applicata.')
      await reload()
    } catch (cause) { setError(errorText(cause)) }
  }

  // Step 3: check-in creates (or links) the stays row the room+PIN login
  // already runs on -- stays.check_out_at carries the departure moment in
  // the property's own timezone/checkout-time setting, the same thing
  // CoreStaysPage's own addStay lets staff type by hand. Reservation source
  // carries over onto the stay (manual/file_import/email_import/opera),
  // same provenance meaning on both tables (shared stay_source enum).
  async function checkIn(reservation: Reservation) {
    if (!hotelId) return
    if (!reservation.room_id) { setError('Assegna una camera prima del check-in.'); return }
    const ok = await confirm({ title: `Eseguire il check-in di ${reservation.guest_last_name}?`, confirmLabel: 'Check-in' })
    if (!ok) return
    setError(null)
    try {
      const checkOutIso = zonedLocalToIso(`${reservation.departure_date}T${defaultCheckOutTime}`, timezone)
      const stayResult = await hotelDb.from('stays').insert({
        hotel_id: hotelId, room_id: reservation.room_id, guest_last_name: reservation.guest_last_name,
        check_in_at: new Date().toISOString(), check_out_at: checkOutIso, source: reservation.source,
      }).select('id').single()
      if (stayResult.error) throw stayResult.error
      const stayId = stayResult.data.id as string
      const result = await hotelDb.from('reservations').update({ status: 'checked_in', stay_id: stayId })
        .eq('hotel_id', hotelId).eq('id', reservation.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Check-in non applicato.')
      await reload()
      pushUndo({
        message: 'Check-in effettuato.',
        undo: async () => {
          await hotelDb.from('reservations').update({ status: 'upcoming', stay_id: null }).eq('hotel_id', hotelId).eq('id', reservation.id)
          await hotelDb.from('stays').delete().eq('hotel_id', hotelId).eq('id', stayId)
          await reload()
        },
      })
    } catch (cause) { setError(errorText(cause)) }
  }

  // Manual early check-out; the departure_date automatic case (cron,
  // auto_close_departed_stays) sets the same two fields and would otherwise
  // reach the same state within its own run, up to 15 minutes later.
  async function checkOutReservation(reservation: Reservation) {
    if (!hotelId || !reservation.stay_id) return
    const ok = await confirm({ title: `Confermare il check-out di ${reservation.guest_last_name}?`, confirmLabel: 'Check-out' })
    if (!ok) return
    setError(null)
    const stayId = reservation.stay_id
    try {
      const nowIso = new Date().toISOString()
      const stayResult = await hotelDb.from('stays').update({ status: 'closed', check_out_at: nowIso })
        .eq('hotel_id', hotelId).eq('id', stayId).select('id').maybeSingle()
      if (stayResult.error) throw stayResult.error
      const result = await hotelDb.from('reservations').update({ status: 'checked_out' })
        .eq('hotel_id', hotelId).eq('id', reservation.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Check-out non applicato.')
      await reload()
      pushUndo({
        message: 'Check-out effettuato.',
        undo: async () => {
          await hotelDb.from('stays').update({ status: 'active' }).eq('hotel_id', hotelId).eq('id', stayId)
          await hotelDb.from('reservations').update({ status: 'checked_in' }).eq('hotel_id', hotelId).eq('id', reservation.id)
          await reload()
        },
      })
    } catch (cause) { setError(errorText(cause)) }
  }

  async function deleteReservation(reservation: Reservation) {
    if (!hotelId) return
    const ok = await confirm({ title: `Eliminare la prenotazione di ${reservation.guest_last_name}?`, confirmLabel: 'Elimina' })
    if (!ok) return
    setError(null)
    try {
      const result = await hotelDb.from('reservations').delete().eq('hotel_id', hotelId).eq('id', reservation.id).select('id').maybeSingle()
      if (result.error) throw result.error
      if (!result.data) throw new Error('Prenotazione non eliminata.')
      await reload()
    } catch (cause) { setError(errorText(cause)) }
  }

  const visible = statusFilter === 'active'
    ? reservations.filter((r) => r.status === 'upcoming' || r.status === 'checked_in')
    : reservations

  return (
    <div className="page-stack">
      <ModuleNav propertyName={runtime.property?.name ?? 'Struttura'} moduleName="Struttura e Team" items={nav.items} value={nav.value} onValueChange={nav.onValueChange} ariaLabel="Struttura e Team" />
      {loading ? <PageState kind="loading" title="Verifica accesso alla struttura…" /> : null}
      {accessError ? <PageState kind="error" title="Impossibile accedere a Struttura e Team." description={accessError} /> : null}
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      {hotelId ? (
        <>
          {canManage ? <CoreReservationsImport hotelId={hotelId} rooms={rooms} onImported={reload} /> : null}
          {canManage ? (
            <section className="shell-card">
              <div className="section-heading split">
                <div><h2>Nuova prenotazione</h2><p>Inserimento manuale, anche senza PMS: pochi secondi, codice generato da solo.</p></div>
              </div>
              <form onSubmit={(e) => { void addReservation(e) }} className="dining-field-grid" style={{ padding: '0 20px 20px', alignItems: 'end' }}>
                <label className="form-field"><span>Camera</span>
                  <Select name="reservation-room" value={roomId} onChange={setRoomId}>
                    <option value="">Non assegnata</option>
                    {rooms.filter((room) => room.active).map((room) => <option key={room.id} value={room.id}>{room.room_number}</option>)}
                  </Select>
                </label>
                <label className="form-field"><span>Cognome ospite</span><input required value={guestLastName} onChange={(e) => setGuestLastName(e.target.value)} /></label>
                <label className="form-field"><span>Arrivo</span><DatePicker value={arrivalDate} onChange={setArrivalDate} ariaLabel="Data arrivo" /></label>
                <label className="form-field"><span>Partenza</span><DatePicker value={departureDate} onChange={setDepartureDate} ariaLabel="Data partenza" /></label>
                <label className="form-field"><span>Email (facoltativa)</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
                <label className="form-field"><span>Telefono (facoltativo)</span><input value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
                <Button variant="primary" type="submit" disabled={busy} style={{ justifySelf: 'start' }}><Plus size={15} /> Crea prenotazione</Button>
              </form>
            </section>
          ) : null}
          <FullscreenableCard label="Prenotazioni">
            <div className="section-heading split">
              <div><h2>Prenotazioni</h2><p>Visibile anche senza il modulo Room Request.</p></div>
              <Select name="reservation-filter" value={statusFilter} onChange={(v) => setStatusFilter(v as 'active' | 'all')}>
                <option value="active">In arrivo e in casa</option>
                <option value="all">Tutte</option>
              </Select>
            </div>
            <div className="settings-list">
              {visible.length === 0 ? <PageState kind="empty" icon={CalendarCheck} title="Nessuna prenotazione." /> : null}
              {visible.map((reservation) => (
                <div key={reservation.id} className="settings-row settings-row-static" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: 10 }}>
                  <span className="settings-row-main">
                    <span>
                      <strong>{reservation.guest_last_name}</strong>
                      {canManage && reservation.status === 'upcoming' ? (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6, marginBlock: 2 }}>
                          <BedDouble size={12} />
                          <Select name={`reservation-room-${reservation.id}`} value={reservation.room_id ?? ''} onChange={(v) => { void assignRoom(reservation, v) }}>
                            <option value="">Camera non assegnata</option>
                            {rooms.filter((room) => room.active).map((room) => <option key={room.id} value={room.id}>Camera {room.room_number}</option>)}
                          </Select>
                        </span>
                      ) : (
                        <small>Camera {reservation.rooms?.room_number ?? '—'}</small>
                      )}
                      <small>{reservation.arrival_date} – {reservation.departure_date} · {RESERVATION_STATUS_LABEL[reservation.status]} · {RESERVATION_SOURCE_LABEL[reservation.source] ?? reservation.source}{reservation.reservation_feedback ? <> · <Star size={11} style={{ display: 'inline', verticalAlign: '-1px', fill: 'currentColor' }} /> {reservation.reservation_feedback.rating}/5</> : null}</small>
                      {reservation.guests?.email || reservation.guests?.phone ? (
                        <small style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {reservation.guests.email ? <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Mail size={12} />{reservation.guests.email}</span> : null}
                          {reservation.guests.phone ? <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Phone size={12} />{reservation.guests.phone}</span> : null}
                        </small>
                      ) : null}
                    </span>
                  </span>
                  {canManage && GUEST_APP_URL && reservation.status !== 'cancelled' && reservation.status !== 'no_show' ? (
                    <span style={{ display: 'flex', gap: 2 }}>
                      <button className="row-action" type="button" onClick={() => { void copyGuestLink(reservation) }} aria-label={`Copia link ospite per ${reservation.guest_last_name}`} title={copiedLinkId === reservation.id ? 'Copiato!' : 'Copia link ospite'}><Copy size={15} /></button>
                      <button className="row-action" type="button" onClick={() => { void openGuestLinkQr(reservation) }} aria-label={`QR link ospite per ${reservation.guest_last_name}`} title="Genera QR"><QrCode size={15} /></button>
                    </span>
                  ) : null}
                  {canManage && reservation.status === 'upcoming' ? (
                    <span style={{ display: 'flex', gap: 2 }}>
                      <button className="row-action" type="button" onClick={() => { void checkIn(reservation) }} aria-label={`Check-in per ${reservation.guest_last_name}`} title="Check-in"><LogIn size={15} /></button>
                      <button className="row-action" type="button" onClick={() => { void changeStatus(reservation, 'no_show') }} aria-label={`Segna no-show per ${reservation.guest_last_name}`} title="No-show"><X size={15} /></button>
                      <button className="row-action danger" type="button" onClick={() => { void changeStatus(reservation, 'cancelled') }} aria-label={`Annulla prenotazione di ${reservation.guest_last_name}`} title="Annulla"><Power size={15} /></button>
                    </span>
                  ) : null}
                  {canManage && reservation.status === 'checked_in' ? (
                    <button className="row-action" type="button" onClick={() => { void checkOutReservation(reservation) }} aria-label={`Check-out per ${reservation.guest_last_name}`} title="Check-out"><LogOut size={15} /></button>
                  ) : null}
                  {canManage ? (
                    <button className="row-action danger" type="button" onClick={() => { void deleteReservation(reservation) }} aria-label={`Elimina prenotazione di ${reservation.guest_last_name}`} title="Elimina"><Trash2 size={15} /></button>
                  ) : null}
                </div>
              ))}
            </div>
          </FullscreenableCard>
          <GuestQrModal
            open={qrReservation !== null}
            onClose={() => setQrReservation(null)}
            hotelName={runtime.property?.name ?? 'Struttura'}
            link={qrReservation?.link ?? ''}
          />
        </>
      ) : null}
      {confirmDialog}
    </div>
  )
}
