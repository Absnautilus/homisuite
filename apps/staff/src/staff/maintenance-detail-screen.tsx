import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import { claimMaintenanceTicket, getMaintenanceTicket, setMaintenanceTicketPriority, setMaintenanceTicketStatus, updateMaintenanceTicketNote } from '@/lib/staff-api'
import { ticketStatusTone } from '@/lib/status-colors'
import { StatusControl, type StatusOption } from '@/components/status-control'
import { AttachmentsSection } from '@/components/attachments-section'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import { cn } from '@/lib/cn'
import type { MaintenanceTicket, MaintenanceTicketPriority, MaintenanceTicketStatus } from '@/lib/types'

const STATUS_ORDER: MaintenanceTicketStatus[] = ['segnalato', 'in_corso', 'risolto']
const PRIORITY_ORDER: MaintenanceTicketPriority[] = ['bassa', 'media', 'urgente']

export function MaintenanceDetailScreen({ ticketId, onBack }: { ticketId: string; onBack: () => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [ticket, setTicket] = useState<MaintenanceTicket | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    const row = await getMaintenanceTicket(supabase, ticketId)
    setTicket(row)
    setNote(row.note)
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId])

  if (!ticket || !staff) return <div className="p-5 text-sm text-muted">{t('common.loading')}</div>

  const statusOptions: StatusOption[] = STATUS_ORDER.map((status) => ({
    key: status,
    label: t(`status.${status}` as const),
    tone: ticketStatusTone(status),
    disabled: status === ticket.status || status === 'segnalato' || (status === 'in_corso' && ticket.status !== 'segnalato') || (status === 'risolto' && ticket.status !== 'in_corso'),
  }))

  async function onStatusChange(next: string) {
    if (!staff) return
    setBusy(true)
    setError(null)
    try {
      if (next === 'in_corso') await claimMaintenanceTicket(supabase, ticketId, staff.profile.id)
      else if (next === 'risolto') await setMaintenanceTicketStatus(supabase, ticket!, 'risolto')
      await load()
    } catch {
      setError(t('ticket.statusUpdateError'))
    } finally {
      setBusy(false)
    }
  }

  async function onSetPriority(priority: MaintenanceTicketPriority) {
    await setMaintenanceTicketPriority(supabase, ticketId, priority)
    await load()
  }

  async function onSaveNote() {
    setBusy(true)
    try {
      await updateMaintenanceTicketNote(supabase, ticketId, note)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex items-center gap-3 px-5 pt-6">
        <button type="button" aria-label={t('ticket.back')} onClick={onBack} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-extrabold text-foreground">{ticket.title}</h1>
          <p className="truncate text-xs text-muted">{ticket.room_number ?? ticket.area}</p>
        </div>
      </div>

      {error ? <p className="mx-5 mt-3 text-sm font-semibold text-bad-ink">{error}</p> : null}

      <div className="mt-5 px-5">
        <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t('ticket.statusTitle')}</p>
        <StatusControl options={statusOptions} value={ticket.status} onChange={(v) => void onStatusChange(v)} busy={busy} />
      </div>

      <div className="mt-6 px-5">
        <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t('ticket.priorityTitle')}</p>
        <div className="grid grid-cols-3 gap-2">
          {PRIORITY_ORDER.map((priority) => {
            const active = priority === ticket.priority
            return (
              <button
                key={priority}
                type="button"
                onClick={() => void onSetPriority(priority)}
                className={cn(
                  'flex h-12 items-center justify-center rounded-xl border-[1.5px] text-sm font-bold',
                  active ? 'border-transparent bg-bad-bg text-bad-ink' : 'border-line-strong bg-surface text-foreground',
                )}
              >
                {t(`priority.${priority}` as const)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-6 px-5">
        <AttachmentsSection propertyId={ticket.property_id} entityType="maintenance_ticket" entityId={ticket.id} title={t('ticket.photosTitle')} />
      </div>

      <div className="mt-6 px-5 pb-8">
        <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t('ticket.notesTitle')}</p>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
        <Button variant="secondary" size="sm" className="mt-2" disabled={busy} onClick={() => void onSaveNote()}>
          {t('common.save')}
        </Button>
      </div>
    </div>
  )
}
