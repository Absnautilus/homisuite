import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Tabs, useUndo } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { createServicePartnerUserCredentials, inviteServicePartnerUser, setServicePartnerUserActive } from '../dining/api'
import type { ServicePartnerUser } from '../dining/types'

const EMPTY_CREDENTIALS_FORM = { fullName: '', email: '', password: '' }
const EMPTY_INVITE_FORM = { fullName: '', email: '' }

// The "who can log into Homisuite Partner for this one operator" list +
// create-account forms -- identical logic Transfer's own PartnerTab and
// Dining's/Experiences' own PartnerAccountsSection each had a copy of
// (createServicePartnerUserCredentials/inviteServicePartnerUser/
// setServicePartnerUserActive are already generic across service_partners.
// kind, see dining/api.ts's own comment) -- pulled out once here so the
// new per-operator slide-over (PartnerOperatorSlideOver) doesn't need a
// fourth copy, and so the three callers don't keep drifting from each
// other the way the old inline copies already had.
export function PartnerAccountManagement({ servicePartnerId, canManage }: { servicePartnerId: string; canManage: boolean }) {
  const [users, setUsers] = useState<ServicePartnerUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [createMode, setCreateMode] = useState<'credentials' | 'email'>('credentials')
  const [credentialsForm, setCredentialsForm] = useState(EMPTY_CREDENTIALS_FORM)
  const [inviteForm, setInviteForm] = useState(EMPTY_INVITE_FORM)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [inviteSent, setInviteSent] = useState(false)
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const { data, error: usersError } = await supabase
        .from('service_partner_users')
        .select('id, full_name, active, created_at')
        .eq('service_partner_id', servicePartnerId)
        .order('created_at')
      if (usersError) throw usersError
      setUsers(data as ServicePartnerUser[])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [servicePartnerId])

  useEffect(() => { void load() }, [load])

  function openCreateForm() {
    setCreating(true)
    setCreateMode('credentials')
    setCredentialsForm(EMPTY_CREDENTIALS_FORM)
    setInviteForm(EMPTY_INVITE_FORM)
    setSubmitError(null)
    setInviteSent(false)
  }

  async function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setSubmitError(null)
    try {
      await createServicePartnerUserCredentials(supabase, servicePartnerId, credentialsForm.fullName.trim(), credentialsForm.email.trim(), credentialsForm.password)
      setCreating(false)
      await load()
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSubmitting(false)
    }
  }

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setSubmitError(null)
    try {
      await inviteServicePartnerUser(supabase, servicePartnerId, inviteForm.fullName.trim(), inviteForm.email.trim())
      setInviteSent(true)
      setInviteForm(EMPTY_INVITE_FORM)
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSubmitting(false)
    }
  }

  async function toggleActive(user: ServicePartnerUser) {
    const was = user.active
    setError(null)
    try {
      await setServicePartnerUserActive(supabase, user.id, !was)
      await load()
      pushUndo({
        message: `${user.full_name} ${was ? 'disattivato' : 'riattivato'}.`,
        undo: async () => {
          await setServicePartnerUserActive(supabase, user.id, was)
          await load()
        },
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
        {users === null ? (
          <li className="muted">Caricamento…</li>
        ) : users.length === 0 ? (
          <li className="muted">Nessun account creato.</li>
        ) : (
          users.map((user) => (
            <li key={user.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>{user.full_name}{!user.active ? ' · disattivato' : ''}</span>
              {canManage ? (
                <Button variant="secondary" size="sm" onClick={() => void toggleActive(user)}>
                  {user.active ? 'Disattiva' : 'Riattiva'}
                </Button>
              ) : null}
            </li>
          ))
        )}
      </ul>

      {canManage ? (
        creating ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <Tabs
              aria-label="Modalità di creazione account"
              items={[
                { value: 'credentials', label: 'Credenziali' },
                { value: 'email', label: 'Invito email' },
              ]}
              value={createMode}
              onValueChange={(next) => { setCreateMode(next as typeof createMode); setSubmitError(null) }}
            />
            {createMode === 'credentials' ? (
              <form onSubmit={(e) => void submitCredentials(e)} style={{ display: 'grid', gap: 8 }}>
                <input required autoComplete="off" placeholder="Nome e cognome" value={credentialsForm.fullName} onChange={(e) => setCredentialsForm((f) => ({ ...f, fullName: e.target.value }))} />
                <input required type="email" autoComplete="off" placeholder="Email" value={credentialsForm.email} onChange={(e) => setCredentialsForm((f) => ({ ...f, email: e.target.value }))} />
                <input required type="password" autoComplete="new-password" minLength={8} maxLength={72} placeholder="Password (min. 8 caratteri)" value={credentialsForm.password} onChange={(e) => setCredentialsForm((f) => ({ ...f, password: e.target.value }))} />
                {submitError ? <p className="form-error" role="alert">{submitError}</p> : null}
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button type="submit" disabled={submitting}>{submitting ? 'Creazione…' : 'Crea account'}</Button>
                  <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Annulla</Button>
                </div>
              </form>
            ) : (
              <form onSubmit={(e) => void submitInvite(e)} style={{ display: 'grid', gap: 8 }}>
                <input required autoComplete="off" placeholder="Nome e cognome" value={inviteForm.fullName} onChange={(e) => setInviteForm((f) => ({ ...f, fullName: e.target.value }))} />
                <input required type="email" autoComplete="off" placeholder="Email" value={inviteForm.email} onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))} />
                {submitError ? <p className="form-error" role="alert">{submitError}</p> : null}
                {inviteSent ? <p className="dining-visibility-note" style={{ marginBottom: 0 }}>Invito inviato.</p> : null}
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button type="submit" disabled={submitting || !inviteForm.fullName.trim() || !inviteForm.email.trim()}>{submitting ? 'Invio…' : 'Invia invito'}</Button>
                  <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Annulla</Button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <Button variant="secondary" onClick={openCreateForm}>+ Crea account</Button>
        )
      ) : null}
    </div>
  )
}
