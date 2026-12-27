import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpCircle, Check, ClipboardCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import { claimMaintenanceTicket, escalateMaintenanceTicket, getMaintenanceTicket, setMaintenanceTicketPriority, setMaintenanceTicketStatus, updateMaintenanceTicketNote } from '@/lib/staff-api'
import { ticketStatusIcon, ticketStatusTone } from '@/lib/status-colors'
import { StatusPill } from '@/components/status-pill'
import { AttachmentsSection } from '@/components/attachments-section'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import { cn } from '@/lib/cn'
import type { MaintenanceTicket, MaintenanceTicketEscalationReason, MaintenanceTicketPriority } from '@/lib/types'

const PRIORITY_ORDER: MaintenanceTicketPriority[] = ['bassa', 'media', 'urgente']

export function MaintenanceDetailScreen({ ticketId, onBack }: { ticketId: string; onBack: () => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [ticket, setTicket] = useState<MaintenanceTicket | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  type EscalateState =
    | { phase: 'idle' }
    | { phase: 'picking_reason' }
    // Picking a reason only categorizes it -- the exact problem and the
    // next step are what a manager actually needs to act, so they're
    // mandatory here, not an optional note filled in separately later.
    | { phase: 'composing'; reason: MaintenanceTicketEscalationReason }
    | { phase: 'sending' }
    | { phase: 'sent' }
    | { phase: 'error' }
  const [escalateState, setEscalateState] = useState<EscalateState>({ phase: 'idle' })
  const [escalateDetail, setEscalateDetail] = useState('')
  const [escalateNextStep, setEscalateNextStep] = useState('')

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

  async function onClaim() {
    if (!staff) return
    setBusy(true)
    setError(null)
    try {
      await claimMaintenanceTicket(supabase, ticketId, staff.profile.id)
      await load()
    } catch {
      setError(t('ticket.statusUpdateError'))
    } finally {
      setBusy(false)
    }
  }

  async function onResolve() {
    if (!staff || !ticket) return
    setBusy(true)
    setError(null)
    try {
      await setMaintenanceTicketStatus(supabase, ticket, 'risolto')
      await load()
    } catch {
      setError(t('ticket.statusUpdateError'))
    } finally {
      setBusy(false)
    }
  }

  async function onEscalate(reason: MaintenanceTicketEscalationReason) {
    if (!staff || !ticket || !escalateDetail.trim() || !escalateNextStep.trim()) return
    setEscalateState({ phase: 'sending' })
    try {
      await escalateMaintenanceTicket(supabase, ticket, reason, escalateDetail.trim(), escalateNextStep.trim(), {
        propertyId: ticket.property_id,
        profileId: staff.profile.authUserId,
        name: staff.profile.name,
        department: staff.profile.department,
      })
      await load()
      setEscalateState({ phase: 'sent' })
      setEscalateDetail('')
      setEscalateNextStep('')
    } catch {
      setEscalateState({ phase: 'error' })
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
        <StatusPill label={t(`status.${ticket.status}` as const)} tone={ticketStatusTone(ticket.status)} icon={ticketStatusIcon(ticket.status)} />
        {ticket.status === 'segnalato' ? (
          <Button size="lg" className="mt-3 w-full gap-2.5 text-lg" disabled={busy} onClick={() => void onClaim()}>
            <ClipboardCheck size={24} /> {t('ticket.claimButton')}
          </Button>
        ) : null}
        {ticket.status === 'in_corso' || ticket.status === 'scalato' ? (
          <Button size="lg" className="mt-3 w-full gap-2.5 text-lg" disabled={busy} onClick={() => void onResolve()}>
            <Check size={24} strokeWidth={3} /> {t('ticket.markResolvedButton')}
          </Button>
        ) : null}
        {ticket.status === 'scalato' && ticket.escalation_reason ? (
          <div className="mt-2 rounded-xl bg-bad-bg px-3 py-2">
            <p className="flex items-center gap-2 text-xs font-semibold text-bad-ink">
              <ArrowUpCircle size={14} className="shrink-0" /> {t(`ticket.escalationReason.${ticket.escalation_reason}` as const)}
            </p>
            {ticket.escalation_detail ? <p className="mt-1 text-xs text-foreground">{ticket.escalation_detail}</p> : null}
            {ticket.escalation_next_step ? (
              <p className="mt-1 text-xs text-muted">
                <span className="font-bold">{t('ticket.escalationNextStepLabel')}:</span> {ticket.escalation_next_step}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-4 px-5">
        {escalateState.phase === 'idle' && (ticket.status === 'in_corso' || ticket.status === 'scalato') ? (
          <button
            type="button"
            onClick={() => setEscalateState({ phase: 'picking_reason' })}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong text-sm font-semibold text-muted"
          >
            <ArrowUpCircle size={18} /> {ticket.status === 'scalato' ? t('ticket.escalateChangeButton') : t('ticket.escalateButton')}
          </button>
        ) : null}

        {escalateState.phase === 'picking_reason' ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-bold tracking-wide text-muted">{t('ticket.escalatePickReason')}</p>
            <Button variant="secondary" size="sm" onClick={() => setEscalateState({ phase: 'composing', reason: 'azienda_esterna' })}>
              {t('ticket.escalationReason.azienda_esterna')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setEscalateState({ phase: 'composing', reason: 'componentistica' })}>
              {t('ticket.escalationReason.componentistica')}
            </Button>
          </div>
        ) : null}

        {escalateState.phase === 'composing' || escalateState.phase === 'sending' ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-bold tracking-wide text-muted">{t('ticket.escalateDetailLabel')}</p>
            <Textarea
              rows={2}
              value={escalateDetail}
              onChange={(e) => setEscalateDetail(e.target.value)}
              placeholder={t('ticket.escalateDetailPlaceholder')}
            />
            <p className="mt-1 text-xs font-bold tracking-wide text-muted">{t('ticket.escalateNextStepLabel')}</p>
            <Textarea
              rows={2}
              value={escalateNextStep}
              onChange={(e) => setEscalateNextStep(e.target.value)}
              placeholder={t('ticket.escalateNextStepPlaceholder')}
            />
            <Button
              size="sm"
              disabled={escalateState.phase === 'sending' || !escalateDetail.trim() || !escalateNextStep.trim()}
              onClick={() => escalateState.phase === 'composing' && void onEscalate(escalateState.reason)}
            >
              {t('ticket.escalateConfirm')}
            </Button>
          </div>
        ) : null}

        {escalateState.phase === 'sent' ? (
          <p className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-3 text-sm font-semibold text-accent">
            <ArrowUpCircle size={16} className="shrink-0" /> {t('ticket.escalateSent')}
          </p>
        ) : null}

        {escalateState.phase === 'error' ? <p className="text-xs font-semibold text-bad-ink">{t('ticket.escalateError')}</p> : null}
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
