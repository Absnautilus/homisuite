import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, LifeBuoy, MessageSquare } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import {
  claimRoomTask,
  completeRoomTask,
  getRoomTask,
  listChecklistItemsForTemplate,
  listTodayStayBadges,
  reportMaintenanceIssue,
  sendHelpRequest,
  sendHousekeepingMessage,
  toggleRoomTaskChecklistItem,
  updateRoomTaskNote,
  type HousekeepingMessagePhraseCode,
  type StayBadge as StayBadgeValue,
} from '@/lib/staff-api'
import { roomStatusTone } from '@/lib/status-colors'
import { StatusControl, type StatusOption } from '@/components/status-control'
import { StayBadge } from '@/components/stay-badge'
import { AttachmentsSection } from '@/components/attachments-section'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import type { ChecklistItem, HousekeepingDepartment, RoomTask, RoomTaskStatus } from '@/lib/types'

const STATUS_ORDER: RoomTaskStatus[] = ['to_clean', 'in_progress', 'cleaned', 'inspected']
const ALL_DEPARTMENTS: HousekeepingDepartment[] = ['housekeeping', 'reception', 'maintenance']

export function RoomDetailScreen({ roomTaskId, onBack }: { roomTaskId: string; onBack: () => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [task, setTask] = useState<RoomTask | null>(null)
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stayBadge, setStayBadge] = useState<StayBadgeValue | null>(null)
  const [helpState, setHelpState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  type ReportState =
    | { phase: 'idle' }
    | { phase: 'open' }
    | { phase: 'sending' }
    | { phase: 'sent'; ticketId: string }
    | { phase: 'error' }
  const [reportState, setReportState] = useState<ReportState>({ phase: 'idle' })
  const [reportText, setReportText] = useState('')
  type DeptMessageState =
    | { phase: 'idle' }
    | { phase: 'picking_department' }
    // department: null = "Tutti" -- a property-wide message, not addressed
    // to one department.
    | { phase: 'composing'; department: HousekeepingDepartment | null }
    | { phase: 'sending' }
    | { phase: 'sent' }
    | { phase: 'error' }
  const [deptMsgState, setDeptMsgState] = useState<DeptMessageState>({ phase: 'idle' })
  const [deptMsgText, setDeptMsgText] = useState('')

  async function load() {
    const row = await getRoomTask(supabase, roomTaskId)
    setTask(row)
    setNote(row.note)
    setItems(row.checklist_template_id ? await listChecklistItemsForTemplate(supabase, row.property_id, row.checklist_template_id) : [])
    // Best-effort, same reasoning as home-screen.tsx's own fetch: a
    // failure here is a missing badge, not a reason to fail the whole
    // room detail load.
    listTodayStayBadges(supabase, row.property_id)
      .then((badges) => setStayBadge(badges.get(row.room_number) ?? null))
      .catch(() => {})
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomTaskId])

  if (!task || !staff) return <div className="p-5 text-sm text-muted">{t('common.loading')}</div>

  // "inspected" is never tappable from this app: staff_profiles accounts
  // with role 'admin' (the only ones allowed to inspect a room, per
  // inspectRoomTask's own caller contract) can't log in here at all --
  // create-staff-account only ever issues the username+PIN flow this app
  // uses to 'operatore' accounts. A supervisor confirms "pronta" from the
  // admin dashboard (apps/web), which already has that control.
  const options: StatusOption[] = STATUS_ORDER.map((status) => ({
    key: status,
    label: t(`status.${status}` as const),
    tone: roomStatusTone(status),
    disabled:
      status === task.status ||
      status === 'to_clean' ||
      status === 'inspected' ||
      (status === 'in_progress' && task.status !== 'to_clean') ||
      (status === 'cleaned' && task.status !== 'in_progress'),
  }))

  async function onStatusChange(next: string) {
    if (!staff || !task) return
    setBusy(true)
    setError(null)
    try {
      if (next === 'in_progress') await claimRoomTask(supabase, roomTaskId, staff.profile.id)
      else if (next === 'cleaned') {
        await completeRoomTask(supabase, roomTaskId)
        // housekeeping-ops UX proposal, phase 5, "Camera pronta": best-effort,
        // same posture as sendHelpRequest elsewhere -- a failed message never
        // blocks the room's own completion, which has already saved. Body is
        // plain Italian (app.homisuite has no per-viewer i18n of its own);
        // apps/staff's own listener re-renders it from phrase_code instead.
        sendHousekeepingMessage(supabase, {
          propertyId: task.property_id,
          roomNumber: task.room_number,
          senderProfileId: staff.profile.authUserId,
          senderName: staff.profile.name,
          senderDepartment: staff.profile.department,
          targetDepartment: 'reception',
          body: `La camera ${task.room_number} \u00e8 pronta`,
          phraseCode: 'room_ready',
          kind: 'system',
        }).catch(() => {})
      }
      await load()
    } catch {
      setError(t('room.statusUpdateError'))
    } finally {
      setBusy(false)
    }
  }

  async function onSendDeptMessage(department: HousekeepingDepartment | null, body: string, phraseCode?: HousekeepingMessagePhraseCode) {
    if (!staff || !task) return
    setDeptMsgState({ phase: 'sending' })
    try {
      await sendHousekeepingMessage(supabase, {
        propertyId: task.property_id,
        roomNumber: task.room_number,
        senderProfileId: staff.profile.authUserId,
        senderName: staff.profile.name,
        senderDepartment: staff.profile.department,
        targetDepartment: department,
        body,
        phraseCode,
        kind: phraseCode ? 'canned' : 'free',
      })
      setDeptMsgState({ phase: 'sent' })
      setDeptMsgText('')
    } catch {
      setDeptMsgState({ phase: 'error' })
    }
  }

  async function onToggleItem(itemId: string, checked: boolean) {
    if (!task) return
    const previous = task
    setTask({ ...task, checked_item_ids: checked ? [...task.checked_item_ids, itemId] : task.checked_item_ids.filter((id) => id !== itemId) })
    try {
      await toggleRoomTaskChecklistItem(supabase, previous, itemId, checked)
    } catch {
      setTask(previous)
    }
  }

  async function onSaveNote() {
    setBusy(true)
    try {
      await updateRoomTaskNote(supabase, roomTaskId, note)
    } finally {
      setBusy(false)
    }
  }

  async function onSendHelp() {
    if (!staff || !task) return
    setHelpState('sending')
    try {
      await sendHelpRequest(supabase, task.property_id, { roomNumber: task.room_number, staffName: staff.profile.name })
      setHelpState('sent')
    } catch {
      setHelpState('error')
    }
  }

  async function onSubmitReport() {
    if (!task || !reportText.trim()) return
    setReportState({ phase: 'sending' })
    try {
      const ticketId = await reportMaintenanceIssue(supabase, task.property_id, task.room_number, reportText.trim(), task.id)
      setReportState({ phase: 'sent', ticketId })
    } catch {
      setReportState({ phase: 'error' })
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex items-center gap-3 px-5 pt-6">
        <button type="button" aria-label={t('room.back')} onClick={onBack} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
          <ArrowLeft size={18} />
        </button>
        <h1 className="text-lg font-extrabold text-foreground">{task.room_number}</h1>
        {stayBadge ? <StayBadge value={stayBadge} /> : null}
      </div>

      {error ? <p className="mx-5 mt-3 text-sm font-semibold text-bad-ink">{error}</p> : null}

      <div className="mt-4 px-5">
        <StatusControl options={options} value={task.status} onChange={(v) => void onStatusChange(v)} busy={busy} />
        {task.status === 'cleaned' || task.status === 'inspected' ? <p className="mt-2 text-xs text-muted">{t('room.supervisorHint')}</p> : null}
      </div>

      <div className="mt-4 px-5">
        {helpState === 'sent' ? (
          <p className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-3 text-sm font-semibold text-accent">
            <LifeBuoy size={16} className="shrink-0" /> {t('room.helpSent')}
          </p>
        ) : (
          <Button variant="danger" size="sm" disabled={helpState === 'sending'} onClick={() => void onSendHelp()}>
            <LifeBuoy size={16} /> {t('room.helpButton')}
          </Button>
        )}
        {helpState === 'error' ? <p className="mt-2 text-xs font-semibold text-bad-ink">{t('room.helpError')}</p> : null}
      </div>

      <div className="mt-4 px-5">
        {reportState.phase === 'idle' ? (
          <button
            type="button"
            onClick={() => setReportState({ phase: 'open' })}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong text-sm font-semibold text-muted"
          >
            <AlertTriangle size={18} /> {t('room.reportIssueButton')}
          </button>
        ) : null}

        {reportState.phase === 'open' || reportState.phase === 'sending' || reportState.phase === 'error' ? (
          <div className="flex flex-col gap-2">
            <Textarea
              rows={2}
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder={t('room.reportIssuePlaceholder')}
            />
            <Button size="sm" disabled={reportState.phase === 'sending' || !reportText.trim()} onClick={() => void onSubmitReport()}>
              {t('room.reportIssueSubmit')}
            </Button>
            {reportState.phase === 'error' ? <p className="text-xs font-semibold text-bad-ink">{t('room.reportIssueError')}</p> : null}
          </div>
        ) : null}

        {reportState.phase === 'sent' ? (
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-3 text-sm font-semibold text-accent">
              <AlertTriangle size={16} className="shrink-0" /> {t('room.reportIssueSent')}
            </p>
            <AttachmentsSection propertyId={task.property_id} entityType="maintenance_ticket" entityId={reportState.ticketId} title={t('room.reportIssuePhotoTitle')} />
          </div>
        ) : null}
      </div>

      <div className="mt-4 px-5">
        {deptMsgState.phase === 'idle' ? (
          <button
            type="button"
            onClick={() => setDeptMsgState({ phase: 'picking_department' })}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong text-sm font-semibold text-muted"
          >
            <MessageSquare size={18} /> {t('room.deptMessageButton')}
          </button>
        ) : null}

        {deptMsgState.phase === 'picking_department' ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-bold tracking-wide text-muted">{t('room.deptMessagePickDept')}</p>
            {ALL_DEPARTMENTS.filter((d) => d !== staff.profile.department).map((d) => (
              <Button key={d} variant="secondary" size="sm" onClick={() => setDeptMsgState({ phase: 'composing', department: d })}>
                {t(`department.${d}` as const)}
              </Button>
            ))}
            <Button variant="secondary" size="sm" onClick={() => setDeptMsgState({ phase: 'composing', department: null })}>
              {t('room.deptMessageAll')}
            </Button>
          </div>
        ) : null}

        {deptMsgState.phase === 'composing' ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-bold tracking-wide text-muted">
              {t('room.deptMessagePickPhrase', { department: deptMsgState.department ? t(`department.${deptMsgState.department}` as const) : t('room.deptMessageAll') })}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void onSendDeptMessage(deptMsgState.department, `Manca il tempo per la camera ${task.room_number}`, 'running_late')}
            >
              {t('room.deptMessageRunningLate', { room: task.room_number })}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void onSendDeptMessage(deptMsgState.department, `Ospite in camera ${task.room_number} chiede assistenza`, 'guest_needs_assistance')}
            >
              {t('room.deptMessageGuestAssistance', { room: task.room_number })}
            </Button>
            <Textarea
              rows={2}
              value={deptMsgText}
              onChange={(e) => setDeptMsgText(e.target.value)}
              placeholder={t('room.deptMessageFreeTextPlaceholder')}
            />
            <Button size="sm" disabled={!deptMsgText.trim()} onClick={() => void onSendDeptMessage(deptMsgState.department, deptMsgText.trim())}>
              {t('room.deptMessageSendFree')}
            </Button>
          </div>
        ) : null}

        {deptMsgState.phase === 'sent' ? (
          <p className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-3 text-sm font-semibold text-accent">
            <MessageSquare size={16} className="shrink-0" /> {t('room.deptMessageSent')}
          </p>
        ) : null}

        {deptMsgState.phase === 'error' ? <p className="text-xs font-semibold text-bad-ink">{t('room.deptMessageError')}</p> : null}
      </div>

      {items.length > 0 ? (
        <div className="mt-6 px-5">
          <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t('room.checklistTitle')}</p>
          <div className="flex flex-col gap-2">
            {items.map((item) => {
              const checked = task.checked_item_ids.includes(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void onToggleItem(item.id, !checked)}
                  className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3 text-left"
                >
                  <span className={checked ? 'flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent text-accent-ink' : 'h-6 w-6 shrink-0 rounded-md border-2 border-line-strong'}>
                    {checked ? <Check size={14} strokeWidth={3} /> : null}
                  </span>
                  <span className={checked ? 'text-sm font-semibold text-muted line-through' : 'text-sm font-semibold text-foreground'}>{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      <div className="mt-6 px-5">
        <AttachmentsSection propertyId={task.property_id} entityType="room_task" entityId={task.id} title={t('room.addPhoto')} />
      </div>

      <div className="mt-6 px-5 pb-8">
        <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t('room.notesTitle')}</p>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('room.notesPlaceholder')} />
        <Button variant="secondary" size="sm" className="mt-2" disabled={busy} onClick={() => void onSaveNote()}>
          {t('room.saveNote')}
        </Button>
      </div>
    </div>
  )
}
