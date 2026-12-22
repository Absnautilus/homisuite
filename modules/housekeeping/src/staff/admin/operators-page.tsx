import { useEffect, useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { Modal, useUndo } from '@homisuite/ui'
import { Card, CardBody } from '@/components/ui/card'
import { Button, LinkButton } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableFrame, TableHead, TableHeaderCell, TableRow } from '@/components/ui/table'
import { FieldError, FieldGroup, Input, Label, Select } from '@/components/ui/field'
import { createOperatorAccount, listStaff, setStaffActive, type OperatorSummary } from '@/lib/admin-api'
import { subscribeToRoster } from '@/lib/staff-api'
import { useLocale } from '@/lib/i18n/locale-context'
import type { TranslationKey } from '@/lib/i18n/dictionaries'
import type { StaffDepartment, StaffRole } from '@/lib/types'
import type { StaffProfile } from '@/lib/staff-types'
import { useConfirm } from '@/components/confirm-dialog'
import { useToast } from '@/components/toast-context'
import type { PlatformStaffManagementLink } from '@/public/HousekeepingModule'

const ROLE_KEY: Record<StaffRole, TranslationKey> = {
  master: 'role.master',
  admin: 'role.admin',
  operatore: 'role.operatore',
}

export function OperatorsPage({
  profile,
  platformStaffManagement,
  hotelId,
}: {
  profile: StaffProfile
  // Account creation and lifecycle live only in Hotsflow Team -- this screen
  // is always embedded today, so this is always supplied by the shell (see
  // HousekeepingModuleGate.tsx). It stays optional in the type only for the
  // legacy, currently-unreachable standalone rendering path in staff-app.tsx;
  // there is no supported way to create a native Housekeeping account from
  // this page regardless.
  platformStaffManagement?: PlatformStaffManagementLink
  /** Embedded mode only: scopes the roster to this hotel. Omit in standalone. */
  hotelId?: string
}) {
  const { t } = useLocale()
  const { push } = useToast()
  const isMaster = profile.role === 'master'
  const [staff, setStaff] = useState<OperatorSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()
  const [createOpen, setCreateOpen] = useState(false)

  async function reload() {
    setStaff(await listStaff(hotelId))
  }

  useEffect(() => {
    reload().catch(() => setError(t('staff.operators.loadError')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotelId])

  // Another admin toggling someone's access from a second device/tab (or
  // Team bridging/unbridging a profile) shows up here without a manual
  // refresh. No scoped hotelId (the legacy standalone path) means nothing
  // safe to filter the subscription by, so it's skipped there.
  useEffect(() => {
    if (!hotelId) return
    return subscribeToRoster(hotelId, () => void reload())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotelId])

  async function onToggle(person: OperatorSummary) {
    if (person.active) {
      const ok = await confirm({
        title: t('staff.operators.deactivateTitle'),
        description: t('staff.operators.deactivateDesc', { name: person.name }),
        confirmLabel: t('staff.operators.deactivateConfirm'),
      })
      if (!ok) return
    }
    setError(null)
    const wasActive = person.active
    const next = !wasActive
    setStaff((current) => current?.map((p) => (p.id === person.id ? { ...p, active: next } : p)) ?? current)
    try {
      await setStaffActive(person.id, next)
      if (next) {
        push(t('common.toast.activated'), 'success')
      } else {
        // No separate success toast for deactivation -- pushUndo's own
        // toast already carries it, with an undo action attached, same as
        // every other destructive toggle in this module (rooms-page.tsx,
        // stays-page.tsx).
        pushUndo({
          message: t('common.toast.deactivated'),
          undo: async () => {
            await setStaffActive(person.id, true)
            setStaff((current) => current?.map((p) => (p.id === person.id ? { ...p, active: true } : p)) ?? current)
          },
        })
      }
    } catch {
      setStaff((current) => current?.map((p) => (p.id === person.id ? { ...p, active: wasActive } : p)) ?? current)
      setError(t('staff.operators.toggleError'))
    }
  }

  return (
    <div className="space-y-6">
      {confirmDialog}
      <div className="admin-panel-title"><h2>{t('staff.operators.title')}</h2></div>

      <Card>
        <CardBody>
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <p className="text-sm text-muted">
              {platformStaffManagement?.description ?? t('staff.operators.accountsManagedElsewhere')}
            </p>
            {platformStaffManagement && (
              <LinkButton className="shrink-0" to={platformStaffManagement.href}>
                {platformStaffManagement.label}
              </LinkButton>
            )}
          </div>
        </CardBody>
      </Card>

      {/* Unlike admin accounts above (Team-only on an embedded hotel, hence
          the card above), create-staff-account's 'operatore' branch stays
          open regardless of embedded status -- Team has no PIN-login
          equivalent for line staff. So this button is never gated on
          platformStaffManagement, only on a resolved hotelId: standalone
          mode's own master-wide roster has no single hotel to create into
          here (see this page's own doc comment), and is unreachable today
          regardless. */}
      {hotelId && (
        <div className="flex justify-end">
          <Button onClick={() => setCreateOpen(true)}><Plus size={16} />{t('staff.operators.newAccount')}</Button>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-bad-ink">{error}</p>}

      {staff === null ? (
        <p role="status" className="text-sm text-muted">{t('staff.operators.loading')}</p>
      ) : (
      <TableFrame>
        <Table aria-label={t('staff.operators.title')}>
          <TableHead>
            <tr>
              <TableHeaderCell>{t('staff.operators.colName')}</TableHeaderCell>
              <TableHeaderCell>{t('staff.operators.colRole')}</TableHeaderCell>
              <TableHeaderCell>{t('staff.operators.colAccess')}</TableHeaderCell>
              <TableHeaderCell>{t('staff.operators.colStatus')}</TableHeaderCell>
              <TableHeaderCell />
            </tr>
          </TableHead>
          <TableBody>
            {staff?.map((person) => {
              // grant-housekeeping-access always inserts role: 'admin' for a
              // Team-bridged member regardless of their real Hotsflow role
              // (see that function's own comment -- Housekeeping's
              // 'operatore' role requires a native login_username, which a
              // Team-bridged account never has). role: 'admin' with no
              // login_username is exactly that case today and going
              // forward (native account creation no longer exists), so
              // showing it as "Admin" here would misrepresent a real
              // Hotsflow operatore. A genuine 'master' row is never
              // produced by the bridge, so that label stays trustworthy.
              const roleLabel =
                person.role === 'operatore'
                  ? t(`department.${person.department ?? 'reception'}`)
                  : person.role === 'admin' && !person.login_username
                    ? '—'
                    : t(ROLE_KEY[person.role])
              // an admin can only ever touch operatori; only master can deactivate an admin,
              // and nobody deactivates a master from this screen
              const canToggle = !platformStaffManagement && (person.role === 'operatore' || (person.role === 'admin' && isMaster))
              return (
                <TableRow key={person.id}>
                  <TableCell className="font-medium text-foreground">{person.name}</TableCell>
                  <TableCell className="text-muted">{roleLabel}</TableCell>
                  <TableCell className="text-muted">{person.login_username ?? <span className="text-muted">{t('staff.operators.accessEmail')}</span>}</TableCell>
                  <TableCell>
                    <Badge className={person.active ? 'bg-ok-bg text-ok-ink' : undefined}>
                      {person.active ? t('staff.operators.statusActive') : t('staff.operators.statusInactive')}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {canToggle && (
                      <button
                        type="button"
                        className="min-h-11 cursor-pointer px-2 text-xs text-muted hover:text-foreground"
                        onClick={() => onToggle(person)}
                      >
                        {person.active ? t('staff.operators.deactivate') : t('staff.operators.reactivate')}
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableFrame>
      )}

      <CreateOperatorModal
        open={createOpen}
        hotelId={hotelId}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          push(t('staff.operators.createSuccess'), 'success')
          void reload()
        }}
      />
    </div>
  )
}

function CreateOperatorModal({ open, hotelId, onClose, onCreated }: {
  open: boolean
  hotelId?: string
  onClose: () => void
  onCreated: () => void
}) {
  const { t } = useLocale()
  const [name, setName] = useState('')
  const [department, setDepartment] = useState<StaffDepartment>('housekeeping')
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Resets the form each time the modal opens rather than on close -- a
  // close-triggered reset would flash the empty state during the closing
  // transition, same reasoning as every other create modal in this module.
  useEffect(() => {
    if (!open) return
    setName('')
    setDepartment('housekeeping')
    setUsername('')
    setPin('')
    setError(null)
    setPending(false)
  }, [open])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || !username.trim() || !/^\d{6}$/.test(pin)) {
      setError(t('staff.operators.createInvalid'))
      return
    }
    setPending(true)
    setError(null)
    try {
      await createOperatorAccount({ hotelId, name: name.trim(), department, username: username.trim(), pin })
      onCreated()
      onClose()
    } catch (cause) {
      // create-staff-account's own username-taken case surfaces as Supabase
      // Auth's raw "User already registered" (English, untranslatable
      // reliably) -- matched loosely here instead of threading a
      // dedicated error code through the Edge Function for one message.
      const message = cause instanceof Error ? cause.message : ''
      setError(/already/i.test(message) ? t('staff.operators.createUsernameTaken') : t('staff.operators.createError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal
      open={open}
      title={t('staff.operators.newAccountTitle')}
      description={t('staff.operators.newAccountDesc')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('staff.confirm.cancel')}</Button>
          <Button variant="primary" type="submit" form="create-operator-form" disabled={pending}>
            {pending ? t('staff.operators.creating') : t('staff.operators.create')}
          </Button>
        </>
      }
    >
      <form id="create-operator-form" onSubmit={onSubmit} className="space-y-4">
        <FieldGroup className="mb-0">
          <Label htmlFor="operator-name" required>{t('staff.operators.fieldName')}</Label>
          <Input id="operator-name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </FieldGroup>
        <FieldGroup className="mb-0">
          <Label htmlFor="operator-department" required>{t('staff.operators.fieldDepartment')}</Label>
          <Select id="operator-department" required value={department} onChange={(e) => setDepartment(e.target.value as StaffDepartment)}>
            <option value="housekeeping">{t('department.housekeeping')}</option>
            <option value="reception">{t('department.reception')}</option>
            <option value="maintenance">{t('department.maintenance')}</option>
          </Select>
        </FieldGroup>
        <FieldGroup className="mb-0">
          <Label htmlFor="operator-username" required>{t('staff.operators.fieldUsername')}</Label>
          <Input id="operator-username" required autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
          <p className="mt-1 text-xs text-muted">{t('staff.operators.usernameHint')}</p>
        </FieldGroup>
        <FieldGroup className="mb-0">
          <Label htmlFor="operator-pin" required>{t('staff.operators.fieldPin')}</Label>
          <Input
            id="operator-pin"
            required
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          <p className="mt-1 text-xs text-muted">{t('staff.operators.pinHint')}</p>
        </FieldGroup>
        <FieldError>{error ?? undefined}</FieldError>
      </form>
    </Modal>
  )
}
