import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, useUndo } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { createServicePartner, createServicePartnerUserCredentials, setServicePartnerUserActive } from '../dining/api'
import type { ServicePartnerUser, ServicePartnerWithContext } from '../dining/types'
import { listServicePartnersForHotel } from './api'
import { readableExperiencesError } from './readableExperiencesError'

interface PartnerAccountsSectionProps {
  hotelId: string
  canManage: boolean
}

const EMPTY_FORM = { fullName: '', email: '', password: '' }

// Same manual-creation shape as Dining's own PartnerAccountsSection --
// createServicePartnerUserCredentials/setServicePartnerUserActive are
// generic across service_partners.kind, so only the listing query
// (listServicePartnersForHotel, Experiences' own, joining through
// `experiences` instead of `restaurants`) is module-specific here.
export function PartnerAccountsSection({ hotelId, canManage }: PartnerAccountsSectionProps) {
  const [partners, setPartners] = useState<ServicePartnerWithContext[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creatingFor, setCreatingFor] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [newPartnerName, setNewPartnerName] = useState('')
  const [creatingPartner, setCreatingPartner] = useState(false)
  const [partnerError, setPartnerError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      setPartners(await listServicePartnersForHotel(supabase, hotelId))
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  function openCreateForm(partnerId: string) {
    setCreatingFor(partnerId)
    setForm(EMPTY_FORM)
    setCreateError(null)
  }

  async function submitCreate(event: FormEvent<HTMLFormElement>, partnerId: string) {
    event.preventDefault()
    setCreating(true)
    setCreateError(null)
    try {
      await createServicePartnerUserCredentials(supabase, partnerId, form.fullName.trim(), form.email.trim(), form.password)
      setCreatingFor(null)
      await load()
    } catch (cause) {
      setCreateError(readableExperiencesError(cause))
    } finally {
      setCreating(false)
    }
  }

  // Creates the partner org itself -- the step that was missing entirely:
  // every partner-account helper below this one only ever adds a login to
  // a service_partners row that already exists, which until now could only
  // come from an experience's own "Gestisci" panel. A freshly created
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
      const created = await createServicePartner(supabase, 'experience_operator', name)
      setNewPartnerName('')
      await load()
      openCreateForm(created.id)
    } catch (cause) {
      setPartnerError(readableExperiencesError(cause))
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
      setError(readableExperiencesError(cause))
    }
  }

  return (
    <section className="shell-card">
      <div className="section-heading" style={{ padding: '16px 20px 0' }}>
        <h2>Account partner</h2>
        <p>Gli account con cui lo staff dell'operatore partner accede a Homisuite Partner per gestire le prenotazioni.</p>
      </div>
      <div style={{ padding: '16px 20px 20px', display: 'grid', gap: 16 }}>
        {error ? <p className="form-error" role="alert">{error}</p> : null}

        {canManage ? (
          <form onSubmit={submitNewPartner} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <label className="form-field" style={{ flex: 1, margin: 0 }}><span>Nuovo operatore partner</span>
              <input value={newPartnerName} onChange={(e) => setNewPartnerName(e.target.value)} placeholder="Nome dell'operatore partner" maxLength={120} />
            </label>
            <Button type="submit" variant="secondary" disabled={creatingPartner || !newPartnerName.trim()}>{creatingPartner ? 'Creazione…' : 'Crea'}</Button>
          </form>
        ) : null}
        {partnerError ? <p className="form-error" role="alert">{partnerError}</p> : null}

        {partners === null ? (
          <p className="muted">Caricamento…</p>
        ) : partners.length === 0 ? (
          <p className="muted">Nessun operatore partner creato finora.</p>
        ) : (
          partners.map((partner) => (
            <div key={partner.id} style={{ border: '1px solid var(--line, #e3e5f3)', borderRadius: 12, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <strong>{partner.name}</strong>
                <span className="muted" style={{ fontSize: 12 }}>{partner.restaurantNames.length > 0 ? partner.restaurantNames.join(', ') : "Non ancora collegato a nessuna esperienza"}</span>
              </div>

              <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0', display: 'grid', gap: 6 }}>
                {partner.users.length === 0 ? (
                  <li className="muted">Nessun account creato.</li>
                ) : (
                  partner.users.map((user) => (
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
                creatingFor === partner.id ? (
                  <form onSubmit={(event) => void submitCreate(event, partner.id)} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
                    <input required autoComplete="off" placeholder="Nome e cognome" value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} />
                    <input required type="email" autoComplete="off" placeholder="Email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
                    <input required type="password" autoComplete="new-password" minLength={8} maxLength={72} placeholder="Password (min. 8 caratteri)" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
                    {createError ? <p className="form-error" role="alert">{createError}</p> : null}
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button type="submit" disabled={creating}>{creating ? 'Creazione…' : 'Crea account'}</Button>
                      <Button type="button" variant="ghost" onClick={() => setCreatingFor(null)}>Annulla</Button>
                    </div>
                  </form>
                ) : (
                  <Button variant="secondary" style={{ marginTop: 12 }} onClick={() => openCreateForm(partner.id)}>+ Crea account</Button>
                )
              ) : null}
            </div>
          ))
        )}
      </div>
    </section>
  )
}
