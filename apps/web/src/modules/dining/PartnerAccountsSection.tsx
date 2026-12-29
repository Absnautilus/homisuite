import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Tabs, useUndo } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { HotelPartnerConnections } from '../partnerDirectory/HotelPartnerConnections'
import { createServicePartner, createServicePartnerUserCredentials, inviteServicePartnerUser, listServicePartnersForHotel, setServicePartnerUserActive } from './api'
import type { ServicePartnerUser, ServicePartnerWithContext } from './types'
import { readableDiningError } from './readableDiningError'

interface PartnerAccountsSectionProps {
  hotelId: string
  canManage: boolean
}

const EMPTY_CREDENTIALS_FORM = { fullName: '', email: '', password: '' }
const EMPTY_INVITE_FORM = { fullName: '', email: '' }

// Manual account creation ("Credenziali") and email invite ("Invito
// email") now live side by side here -- the invite used to be the
// restaurant's own RestaurantManagementSlideOver's sole account-creation
// path (its "Operativo" tab), duplicating this section's own manual path
// for the exact same service_partner_users row. Consolidated here (the
// one place partner accounts are managed, see pages/PartnerPage.tsx),
// so the slide-over no longer offers either -- it keeps only the
// restaurant-scoped fields that don't belong here (commercial_agreement/
// commission_*/contact_*, and picking which partner this one restaurant
// links to -- those are per-restaurant data, not per-partner, so moving
// them to a partner-level page would be wrong, not just inconvenient).
export function PartnerAccountsSection({ hotelId, canManage }: PartnerAccountsSectionProps) {
  const [partners, setPartners] = useState<ServicePartnerWithContext[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creatingFor, setCreatingFor] = useState<string | null>(null)
  const [createMode, setCreateMode] = useState<'credentials' | 'email'>('credentials')
  const [credentialsForm, setCredentialsForm] = useState(EMPTY_CREDENTIALS_FORM)
  const [inviteForm, setInviteForm] = useState(EMPTY_INVITE_FORM)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [inviteSentFor, setInviteSentFor] = useState<string | null>(null)
  const [newPartnerName, setNewPartnerName] = useState('')
  const [creatingPartner, setCreatingPartner] = useState(false)
  const [partnerError, setPartnerError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      setPartners(await listServicePartnersForHotel(supabase, hotelId))
    } catch (cause) {
      setError(readableDiningError(cause))
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  function openCreateForm(partnerId: string) {
    setCreatingFor(partnerId)
    setCreateMode('credentials')
    setCredentialsForm(EMPTY_CREDENTIALS_FORM)
    setInviteForm(EMPTY_INVITE_FORM)
    setCreateError(null)
    setInviteSentFor(null)
  }

  async function submitCredentials(event: FormEvent<HTMLFormElement>, partnerId: string) {
    event.preventDefault()
    setCreating(true)
    setCreateError(null)
    try {
      await createServicePartnerUserCredentials(supabase, partnerId, credentialsForm.fullName.trim(), credentialsForm.email.trim(), credentialsForm.password)
      setCreatingFor(null)
      await load()
    } catch (cause) {
      setCreateError(readableDiningError(cause))
    } finally {
      setCreating(false)
    }
  }

  async function submitInvite(event: FormEvent<HTMLFormElement>, partnerId: string) {
    event.preventDefault()
    setCreating(true)
    setCreateError(null)
    try {
      await inviteServicePartnerUser(supabase, partnerId, inviteForm.fullName.trim(), inviteForm.email.trim())
      setInviteSentFor(partnerId)
      setInviteForm(EMPTY_INVITE_FORM)
    } catch (cause) {
      setCreateError(readableDiningError(cause))
    } finally {
      setCreating(false)
    }
  }

  // Creates the partner org itself -- the step that was missing entirely:
  // every partner-account helper below this one only ever adds a login to
  // a service_partners row that already exists, which until now could only
  // come from a restaurant's own "Gestisci" panel. A freshly created
  // partner has no login yet, so this opens that same create-account form
  // immediately rather than leaving the person to find the new row in the
  // list and click again.
  async function submitNewPartner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newPartnerName.trim()
    if (!name) return
    setCreatingPartner(true)
    setPartnerError(null)
    try {
      const created = await createServicePartner(supabase, 'restaurant', name)
      setNewPartnerName('')
      await load()
      openCreateForm(created.id)
    } catch (cause) {
      setPartnerError(readableDiningError(cause))
    } finally {
      setCreatingPartner(false)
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
      setError(readableDiningError(cause))
    }
  }

  return (
    <div className="page-stack">
    <section className="shell-card">
      <div className="section-heading" style={{ padding: '16px 20px 0' }}>
        <h2>Ristoranti partner</h2>
        <p>
          {partners === null ? 'Gli account con cui lo staff del ristorante partner accede a Homisuite Partner per gestire le prenotazioni.'
            : partners.length === 0 ? 'Nessun ristorante partner creato finora.'
            : `${partners.length} ${partners.length === 1 ? 'ristorante partner' : 'ristoranti partner'}.`}
        </p>
      </div>
      <div style={{ padding: '16px 20px 20px', display: 'grid', gap: 16 }}>
        {error ? <p className="form-error" role="alert">{error}</p> : null}

        {canManage ? (
          <form onSubmit={submitNewPartner} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <label className="form-field" style={{ flex: 1, margin: 0 }}><span>Nuovo ristorante partner</span>
              <input value={newPartnerName} onChange={(e) => setNewPartnerName(e.target.value)} placeholder="Nome del ristorante partner" maxLength={120} />
            </label>
            <Button type="submit" variant="secondary" disabled={creatingPartner || !newPartnerName.trim()}>{creatingPartner ? 'Creazione…' : 'Crea'}</Button>
          </form>
        ) : null}
        {partnerError ? <p className="form-error" role="alert">{partnerError}</p> : null}

        {partners === null ? (
          <p className="muted">Caricamento…</p>
        ) : (
          partners.map((partner) => (
            <div key={partner.id} style={{ border: '1px solid var(--line, #e3e5f3)', borderRadius: 12, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <strong>{partner.name}</strong>
                <span className="muted" style={{ fontSize: 12 }}>{partner.restaurantNames.length > 0 ? partner.restaurantNames.join(', ') : 'Non ancora collegato a nessun ristorante'}</span>
              </div>

              <p className="muted" style={{ fontSize: 12, margin: '6px 0 0' }}>
                {partner.users.length === 0 ? 'Nessun account creato.' : `${partner.users.length} ${partner.users.length === 1 ? 'account' : 'account'} creati.`}
              </p>
              <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0', display: 'grid', gap: 6 }}>
                {partner.users.map((user) => (
                  <li key={user.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span>{user.full_name}{!user.active ? ' · disattivato' : ''}</span>
                    {canManage ? (
                      <Button variant="secondary" size="sm" onClick={() => void toggleActive(user)}>
                        {user.active ? 'Disattiva' : 'Riattiva'}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>

              {canManage ? (
                creatingFor === partner.id ? (
                  <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
                    <Tabs
                      aria-label="Modalità di creazione account"
                      items={[
                        { value: 'credentials', label: 'Credenziali' },
                        { value: 'email', label: 'Invito email' },
                      ]}
                      value={createMode}
                      onValueChange={(next) => { setCreateMode(next as typeof createMode); setCreateError(null) }}
                    />
                    {createMode === 'credentials' ? (
                      <form onSubmit={(event) => void submitCredentials(event, partner.id)} style={{ display: 'grid', gap: 8 }}>
                        <input required autoComplete="off" placeholder="Nome e cognome" value={credentialsForm.fullName} onChange={(e) => setCredentialsForm((f) => ({ ...f, fullName: e.target.value }))} />
                        <input required type="email" autoComplete="off" placeholder="Email" value={credentialsForm.email} onChange={(e) => setCredentialsForm((f) => ({ ...f, email: e.target.value }))} />
                        <input required type="password" autoComplete="new-password" minLength={8} maxLength={72} placeholder="Password (min. 8 caratteri)" value={credentialsForm.password} onChange={(e) => setCredentialsForm((f) => ({ ...f, password: e.target.value }))} />
                        {createError ? <p className="form-error" role="alert">{createError}</p> : null}
                        <div style={{ display: 'flex', gap: 8 }}>
                          <Button type="submit" disabled={creating}>{creating ? 'Creazione…' : 'Crea account'}</Button>
                          <Button type="button" variant="ghost" onClick={() => setCreatingFor(null)}>Annulla</Button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={(event) => void submitInvite(event, partner.id)} style={{ display: 'grid', gap: 8 }}>
                        <input required autoComplete="off" placeholder="Nome e cognome" value={inviteForm.fullName} onChange={(e) => setInviteForm((f) => ({ ...f, fullName: e.target.value }))} />
                        <input required type="email" autoComplete="off" placeholder="Email" value={inviteForm.email} onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))} />
                        {createError ? <p className="form-error" role="alert">{createError}</p> : null}
                        {inviteSentFor === partner.id ? <p className="dining-visibility-note" style={{ marginBottom: 0 }}>Invito inviato.</p> : null}
                        <div style={{ display: 'flex', gap: 8 }}>
                          <Button type="submit" disabled={creating || !inviteForm.fullName.trim() || !inviteForm.email.trim()}>{creating ? 'Invio…' : 'Invia invito'}</Button>
                          <Button type="button" variant="ghost" onClick={() => setCreatingFor(null)}>Annulla</Button>
                        </div>
                      </form>
                    )}
                  </div>
                ) : (
                  <Button variant="secondary" style={{ marginTop: 12 }} onClick={() => openCreateForm(partner.id)}>+ Crea account</Button>
                )
              ) : null}
            </div>
          ))
        )}
      </div>
    </section>

    <HotelPartnerConnections hotelId={hotelId} canManage={canManage} kind="restaurant" />
    </div>
  )
}
