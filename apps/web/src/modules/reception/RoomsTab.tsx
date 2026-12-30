import { useEffect, useMemo, useState } from 'react'
import { BellRing, DoorOpen, Moon, Repeat, Sunrise, Wrench, X } from 'lucide-react'
import { Button } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { Select } from '../../components/Select'
import { PageState } from '../../components/PageState'
import { ROOM_TASK_STATUS_ICON } from '../housekeeping-ops/statusIcons'
import {
  createRoomException, listRoomExceptions, loadRoomBoard, resolveRoomException, subscribeToRoomExceptions,
} from './api'
import type { RoomBoardRow, RoomException, RoomExceptionType } from './types'

const EXCEPTION_LABEL: Record<RoomExceptionType, string> = {
  early_check_in: 'Early check-in',
  late_check_out: 'Late check-out',
  vip: 'VIP',
  room_change: 'Cambio camera',
  out_of_service: 'Fuori servizio',
}

const EXCEPTION_ICON: Record<RoomExceptionType, typeof Sunrise> = {
  early_check_in: Sunrise,
  late_check_out: Moon,
  vip: BellRing,
  room_change: Repeat,
  out_of_service: Wrench,
}

const HK_STATUS_LABEL: Record<string, string> = { to_clean: 'Da pulire', in_progress: 'In corso', cleaned: 'Pulita', inspected: 'Ispezionata' }

export function RoomsTab({ propertyId, canManage }: { propertyId: string; canManage: boolean }) {
  const runtime = useModuleRuntime()
  const [rooms, setRooms] = useState<RoomBoardRow[]>([])
  const [exceptions, setExceptions] = useState<RoomException[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  const [newRoom, setNewRoom] = useState('')
  const [newType, setNewType] = useState<RoomExceptionType>('vip')
  const [newNote, setNewNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function reload() {
    try {
      const [roomBoard, roomExceptions] = await Promise.all([
        loadRoomBoard(supabase, propertyId),
        listRoomExceptions(supabase, propertyId),
      ])
      setRooms(roomBoard)
      setExceptions(roomExceptions)
      setState('ready')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setState('error')
    }
  }

  useEffect(() => {
    void reload()
    const unsubscribe = subscribeToRoomExceptions(supabase, propertyId, () => void reload())
    return unsubscribe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId])

  const exceptionsByRoom = useMemo(() => {
    const map = new Map<string, RoomException[]>()
    for (const exception of exceptions) {
      const list = map.get(exception.room_number) ?? []
      list.push(exception)
      map.set(exception.room_number, list)
    }
    return map
  }, [exceptions])

  async function submit() {
    if (!newRoom) return
    setSaving(true)
    setFormError(null)
    try {
      await createRoomException(supabase, propertyId, runtime.profile?.id ?? null, newRoom, newType, newNote.trim() || null)
      setNewRoom('')
      setNewNote('')
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  async function resolve(exception: RoomException) {
    try {
      await resolveRoomException(supabase, exception.id, runtime.profile?.id ?? null)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  if (state === 'loading') return <PageState kind="loading" title="Caricamento camere…" />
  if (state === 'error') return <PageState kind="error" title="Impossibile caricare le camere." description={error ?? undefined} />

  return (
    <div className="page-stack">
      {canManage ? (
        <section className="shell-card" style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>Nuova eccezione</h2>
          <div className="modal-form">
            <label className="form-field"><span>Camera</span>
              <Select id="room-exception-room" name="room_number" value={newRoom} onChange={setNewRoom}>
                <option value="">Seleziona…</option>
                {rooms.map((room) => <option key={room.room_number} value={room.room_number}>{room.room_number}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Tipo</span>
              <Select id="room-exception-type" name="exception_type" value={newType} onChange={(value) => setNewType(value as RoomExceptionType)}>
                {Object.entries(EXCEPTION_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Nota (opzionale)</span>
              <input value={newNote} onChange={(event) => setNewNote(event.target.value)} placeholder="Es. Cliente abituale, camera con vista" />
            </label>
          </div>
          {formError ? <p className="shell-alert error" role="alert" style={{ marginTop: 10 }}>{formError}</p> : null}
          <Button onClick={() => void submit()} disabled={saving || !newRoom} style={{ marginTop: 10 }}>
            {saving ? 'Salvataggio…' : 'Aggiungi eccezione'}
          </Button>
        </section>
      ) : null}

      <section className="shell-card" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Camere</h2>
        {rooms.length === 0 ? (
          <p className="muted">Nessuna camera attiva per questa struttura.</p>
        ) : (
          <table className="home-svc-table">
            <thead>
              <tr><th>Camera</th><th>Zona</th><th>Pulizia</th><th>Eccezioni</th></tr>
            </thead>
            <tbody>
              {rooms.map((room) => {
                const StatusIcon = room.hk_status ? ROOM_TASK_STATUS_ICON[room.hk_status as keyof typeof ROOM_TASK_STATUS_ICON] : DoorOpen
                const roomExceptions = exceptionsByRoom.get(room.room_number) ?? []
                return (
                  <tr key={room.room_number}>
                    <td>{room.room_number}</td>
                    <td className="muted">{room.zone ?? '—'}</td>
                    <td>
                      {room.hk_status ? (
                        <span className={`hk-pill has-icon status-${room.hk_status}`}><StatusIcon size={12} />{HK_STATUS_LABEL[room.hk_status] ?? room.hk_status}</span>
                      ) : <span className="muted">—</span>}
                      {room.hk_do_not_disturb ? <span className="hk-pill status-escalated" style={{ marginLeft: 6 }}>DND</span> : null}
                    </td>
                    <td>
                      <div className="room-exception-chips">
                        {roomExceptions.length === 0 ? <span className="muted">—</span> : roomExceptions.map((exception) => {
                          const Icon = EXCEPTION_ICON[exception.exception_type]
                          return (
                            <span key={exception.id} className="room-exception-chip" title={exception.note ?? undefined}>
                              <Icon size={12} />{EXCEPTION_LABEL[exception.exception_type]}
                              {canManage ? (
                                <button type="button" onClick={() => void resolve(exception)} aria-label="Risolvi eccezione"><X size={11} /></button>
                              ) : null}
                            </span>
                          )
                        })}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
