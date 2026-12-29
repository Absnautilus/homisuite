import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, ClipboardCheck, LifeBuoy, MessageSquare } from 'lucide-react'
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
  type StayBadgeInfo,
} from '@/lib/staff-api'
import { roomStatusIcon, roomStatusTone } from '@/lib/status-colors'
import { StatusPill } from '@/components/status-pill'
import { DndBadge, StayBadge } from '@/components/stay-badge'
import { AttachmentsSection } from '@/components/attachments-section'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import type { ChecklistItem, HousekeepingDepartment, RoomTask } from '@/lib/types'

const ALL_DEPARTMENTS: HousekeepingDepartment[] = ['housekeeping', 'reception', 'maintenance']

export function RoomDetailScreen({ roomTaskId, onBack }: { roomTaskId: string; onBack: () => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [task, setTask] = useState<RoomTask | null>(null)
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stayBadge, setStayBadge] = useState<StayBadgeInfo | null>(null)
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

  // A departure gets the full checklist regardless. A stayover only shows
  // items due tonight (stay night % recurrence_every_days === 0) -- the
  // rest simply aren't shown here (unlike apps/web's manager view, which
  // shows every item with a due/not-due badge for oversight: this app's
  // own accessibility-first design keeps the cameriera's list to exactly
  // what she needs to do, nothing to read past).
  const dueItems = stayBadge?.badge === 'staying' && stayBadge.night != null
    ? items.filter((item) => stayBadge.night! % item.recurrence_every_days === 0)
    : items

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

  // The claim/complete action is the one thing every visit to this screen
  // ends with -- pinned in its own footer (same scroll-area-plus-fixed-
  // footer shape staff-app.tsx already uses for BottomNav) so it's always
  // one thumb-reach away, never something to scroll back up for. Everything
  // read-only or task-relevant (status, checklist) comes first in the
  // scrollable area; the situational escape hatches (help, report a
  // problem, message the department) sit after it, reachable but not
  // competing with "what do I actually need to do" for the first glance.
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center gap-3 px-5 pt-6">
          <button type="button" aria-label={t('room.back')} onClick={onBack} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
            <ArrowLeft size={18} />
          </button>
          <h1 className="text-lg font-extrabold text-foreground">{task.room_number}</h1>
          {stayBadge ? <StayBadge info={stayBadge} /> : null}
          {task.do_not_disturb ? <DndBadge /> : null}
        </div>

        {error ? <p className="mx-5 mt-3 text-sm font-semibold text-bad-ink">{error}</p> : null}

        <div className="mt-4 px-5">
          <StatusPill label={t(`status.${task.status}` as const)} tone={roomStatusTone(task.status)} icon={roomStatusIcon(task.status)} />
          {task.status === 'cleaned' || task.status === 'inspected' ? <p className="mt-2 text-xs text-muted">{t('room.supervisorHint')}</p> : null}
        </div>

        {dueItems.length > 0 ? (
          <div className="mt-6 px-5">
            <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t('room.checklistTitle')}</p>
            <div className="flex flex-col gap-2">
              {dueItems.map((item) => {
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

        <div className="mt-6 px-5">
          <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t('room.notesTitle')}</p>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('room.notesPlaceholder')} />
          <div className="mt-2 flex justify-end">
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void onSaveNote()}>
              {t('room.saveNote')}
            </Button>
          </div>
        </div>

        {/* Every row below reads the same way: the question in plain text on
            the left, one real round button as the only tap target on the
            right -- same position every time, so "where do I tap" never
            has to be relearned per row, and nothing dashed or ambiguous
            stands in for a button. */}
        <div className="mt-6 px-5">
          {helpState === 'sent' ? (
            <p className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-3 text-sm font-semibold text-accent">
              <LifeBuoy size={16} className="shrink-0" /> {t('room.helpSent')}
            </p>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
              <span className="text-sm font-semibold text-foreground">{t('room.helpButton')}</span>
              <button
                type="button"
                aria-label={t('room.helpButton')}
                disabled={helpState === 'sending'}
                onClick={() => void onSendHelp()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-bad-ink/25 bg-bad-bg text-bad-ink disabled:opacity-45"
              >
                <LifeBuoy size={18} />
              </button>
            </div>
          )}
          {helpState === 'error' ? <p className="mt-2 text-xs font-semibold text-bad-ink">{t('room.helpError')}</p> : null}
        </div>

        <div className="mt-4 px-5">
          {reportState.phase === 'idle' ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
              <span className="text-sm font-semibold text-foreground">{t('room.reportIssueButton')}</span>
              <button
                type="button"
                aria-label={t('room.reportIssueButton')}
                onClick={() => setReportState({ phase: 'open' })}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-foreground/70"
              >
                <AlertTriangle size={18} />
              </button>
            </div>
          ) : null}

          {reportState.phase === 'open' || reportState.phase === 'sending' || reportState.phase === 'error' ? (
            <div className="mt-2 flex flex-col gap-2">
              <Textarea
                rows={2}
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder={t('room.reportIssuePlaceholder')}
              />
              <div className="flex justify-end">
                <Button size="sm" disabled={reportState.phase === 'sending' || !reportText.trim()} onClick={() => void onSubmitReport()}>
                  {t('room.reportIssueSubmit')}
                </Button>
              </div>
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

        <div className="mt-4 px-5 pb-6">
          {deptMsgState.phase === 'idle' ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
              <span className="text-sm font-semibold text-foreground">{t('room.deptMessageButton')}</span>
              <button
                type="button"
                aria-label={t('room.deptMessageButton')}
                onClick={() => setDeptMsgState({ phase: 'picking_department' })}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-foreground/70"
              >
                <MessageSquare size={18} />
              </button>
            </div>
          ) : null}

          {deptMsgState.phase === 'picking_department' ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-bold tracking-wide text-muted">{t('room.deptMessagePickDept')}</p>
              {ALL_DEPARTMENTS.filter((d) => !staff.profile.departments.includes(d)).map((d) => (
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
              <div className="flex justify-end">
                <Button size="sm" disabled={!deptMsgText.trim()} onClick={() => void onSendDeptMessage(deptMsgState.department, deptMsgText.trim())}>
                  {t('room.deptMessageSendFree')}
                </Button>
              </div>
            </div>
          ) : null}

          {deptMsgState.phase === 'sent' ? (
            <p className="flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-3 text-sm font-semibold text-accent">
              <MessageSquare size={16} className="shrink-0" /> {t('room.deptMessageSent')}
            </p>
          ) : null}

          {deptMsgState.phase === 'error' ? <p className="text-xs font-semibold text-bad-ink">{t('room.deptMessageError')}</p> : null}
        </div>
      </div>

      {task.status === 'to_clean' || task.status === 'in_progress' ? (
        <div className="border-t border-line bg-surface px-5 py-4">
          {task.status === 'to_clean' ? (
            <Button size="lg" className="w-full gap-2.5 text-lg" disabled={busy} onClick={() => void onStatusChange('in_progress')}>
              <ClipboardCheck size={24} /> {t('room.claimButton')}
            </Button>
          ) : (
            <Button size="lg" className="w-full gap-2.5 text-lg" disabled={busy} onClick={() => void onStatusChange('cleaned')}>
              <Check size={24} strokeWidth={3} /> {t('room.markCleaned')}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}
