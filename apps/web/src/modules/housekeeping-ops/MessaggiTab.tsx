import { useCallback, useEffect, useState } from 'react'
import { Button } from '@homisuite/ui'
import { Send } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { getMyHousekeepingDepartment, listHousekeepingMessages, markHousekeepingMessagesRead, sendHousekeepingMessage, subscribeToHousekeepingMessages } from './api'
import type { HousekeepingDepartment, HousekeepingMessage } from './types'

const DEPARTMENT_LABELS: Record<HousekeepingDepartment, string> = {
  housekeeping: 'Pulizie',
  reception: 'Reception',
  maintenance: 'Manutenzione',
  porter: 'Facchino',
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

// The shared chat apps/staff's "Camera pronta"/"frasi pronte" also write
// to (housekeeping_messages) -- same table, same RLS, read here with no
// filtering by department: this is meant as one shared team channel (the
// "equivalenza fra viste" the two apps give each other), not a private
// inbox per department.
export function MessaggiTab({ propertyId }: { propertyId: string }) {
  const runtime = useModuleRuntime()
  const profileId = runtime.session?.user.id ?? null
  const senderName = runtime.profile?.fullName ?? 'Staff'
  const [myDepartment, setMyDepartment] = useState<HousekeepingDepartment | null>(null)
  const [messages, setMessages] = useState<HousekeepingMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)

  const load = useCallback(async () => {
    try {
      setError(null)
      setMessages(await listHousekeepingMessages(supabase, propertyId))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare i messaggi.')
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  useEffect(() => { void load() }, [load])
  useEffect(() => subscribeToHousekeepingMessages(supabase, propertyId, (message) => {
    setMessages((prev) => [message, ...prev])
  }), [propertyId])

  useEffect(() => {
    if (!profileId) return
    void getMyHousekeepingDepartment(supabase, propertyId, profileId).then(setMyDepartment).catch(() => {})
  }, [propertyId, profileId])

  // Opening the tab marks everything seen so far as read -- same gesture
  // the shell bell's dropdown uses, so either entry point clears the badge.
  useEffect(() => {
    if (!profileId) return
    void markHousekeepingMessagesRead(supabase, propertyId, profileId).catch(() => {})
  }, [propertyId, profileId])

  async function onSend() {
    if (!profileId || !body.trim()) return
    setSending(true)
    setError(null)
    try {
      await sendHousekeepingMessage(supabase, {
        propertyId,
        senderProfileId: profileId,
        senderName,
        senderDepartment: myDepartment,
        targetDepartment: (target || null) as HousekeepingDepartment | null,
        body: body.trim(),
      })
      setBody('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile inviare il messaggio.')
    } finally {
      setSending(false)
    }
  }

  return (
    <FullscreenableCard label="Messaggi">
      <div className="dining-grid-toolbar">
        <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Messaggi</h2>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>Condivisi con l'app staff (staff.homisuite.com)</p>
      </div>

      <div style={{ padding: '0 20px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ width: 160 }}>
            <Select id="hk-message-target" name="target" value={target} onChange={setTarget}>
              <option value="">A tutti</option>
              {(Object.keys(DEPARTMENT_LABELS) as HousekeepingDepartment[]).map((d) => <option key={d} value={d}>{DEPARTMENT_LABELS[d]}</option>)}
            </Select>
          </div>
          <input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !sending && body.trim()) void onSend() }}
            placeholder="Scrivi un messaggio…"
            style={{ flex: 1 }}
          />
          <Button variant="primary" disabled={sending || !body.trim()} onClick={() => void onSend()}><Send size={15} /> Invia</Button>
        </div>
      </div>

      {error ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{error}</div> : null}
      {loading ? (
        <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>
      ) : messages.length === 0 ? (
        <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun messaggio.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '0 20px 20px' }}>
          {messages.map((message) => (
            <div key={message.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12, color: 'var(--muted)' }}>
                <strong style={{ color: 'var(--ink)' }}>{message.sender_name}</strong>
                {message.sender_department ? <span>({DEPARTMENT_LABELS[message.sender_department]})</span> : null}
                <span>&rarr; {message.target_department ? DEPARTMENT_LABELS[message.target_department] : 'Tutti'}</span>
                {message.room_number ? <span>&middot; Camera {message.room_number}</span> : null}
                <span style={{ marginLeft: 'auto' }}>{formatTime(message.created_at)}</span>
              </div>
              <p style={{ margin: 0, fontSize: 13.5 }}>{message.body}</p>
            </div>
          ))}
        </div>
      )}
    </FullscreenableCard>
  )
}
