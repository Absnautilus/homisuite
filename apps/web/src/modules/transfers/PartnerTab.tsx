import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, Tabs, useUndo } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { HotelPartnerConnections } from '../partnerDirectory/HotelPartnerConnections'
import { createServicePartnerUserCredentials, inviteServicePartnerUser, setServicePartnerUserActive } from '../dining/api'
import { COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS } from '../dining/types'
import type { CommissionBasis, CommissionType, ServicePartnerUser } from '../dining/types'
import {
  createTaxiCompany, listActiveTaxiCompaniesForHotel, listTaxiCompanies, saveTaxiCompanyTerms,
  setTaxiCompanyLinkActive, type ActiveTaxiCompany, type TaxiCompanyOption, type TaxiCompanyTerms,
} from './api'
import { readableTransfersError } from './readableTransfersError'

interface PartnerTabProps {
  hotelId: string
  canManage: boolean
}

const EMPTY_CREDENTIALS_FORM = { fullName: '', email: '', password: '' }
const EMPTY_INVITE_FORM = { fullName: '', email: '' }

// Moved here from the old Transfer-only SettingsTab (see Partner's own
// header comment): a hotel can have several taxi companies active at once
// (the old "exactly one" model via hotels.primary_taxi_company_id was a
// deliberate stopgap -- see the migration that replaced it) -- same
// per-partner `.map()` shape Dining's/Experiences' own
// PartnerAccountsSection already use, just with the commercial-terms form
// folded into each company's own block instead of living separately.
export function PartnerTab({ hotelId, canManage }: PartnerTabProps) {
  const [active, setActive] = useState<ActiveTaxiCompany[] | null>(null)
  const [allCompanies, setAllCompanies] = useState<TaxiCompanyOption[]>([])
  const [usersByCompany, setUsersByCompany] = useState<Record<string, ServicePartnerUser[]>>({})
  const [error, setError] = useState<string | null>(null)
  const [newCompanyName, setNewCompanyName] = useState('')
  const [addingExistingId, setAddingExistingId] = useState('')
  const [addingCompany, setAddingCompany] = useState(false)
  const [creatingUserFor, setCreatingUserFor] = useState<string | null>(null)
  const [userCreateMode, setUserCreateMode] = useState<'credentials' | 'email'>('credentials')
  const [credentialsForm, setCredentialsForm] = useState(EMPTY_CREDENTIALS_FORM)
  const [inviteForm, setInviteForm] = useState(EMPTY_INVITE_FORM)
  const [userCreating, setUserCreating] = useState(false)
  const [userError, setUserError] = useState<string | null>(null)
  const [inviteSentFor, setInviteSentFor] = useState<string | null>(null)
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const [activeList, companyList] = await Promise.all([
        listActiveTaxiCompaniesForHotel(supabase, hotelId),
        listTaxiCompanies(supabase),
      ])
      setActive(activeList)
      setAllCompanies(companyList)
      if (activeList.length > 0) {
        const { data: userRows, error: usersError } = await supabase
          .from('service_partner_users')
          .select('id, full_name, active, created_at, service_partner_id')
          .in('service_partner_id', activeList.map((c) => c.id))
          .order('created_at')
        if (usersError) throw usersError
        const grouped: Record<string, ServicePartnerUser[]> = {}
        for (const row of (userRows ?? []) as Array<ServicePartnerUser & { service_partner_id: string }>) {
          grouped[row.service_partner_id] ??= []
          grouped[row.service_partner_id].push(row)
        }
        setUsersByCompany(grouped)
      } else {
        setUsersByCompany({})
      }
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  const unlinkedCompanies = allCompanies.filter((c) => !active?.some((a) => a.id === c.id))

  async function addExisting(id: string) {
    if (!id) return
    try {
      setError(null)
      await setTaxiCompanyLinkActive(supabase, hotelId, id, true)
      setAddingExistingId('')
      await load()
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }

  async function createAndAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newCompanyName.trim()
    if (!name) return
    setAddingCompany(true)
    setError(null)
    try {
      const created = await createTaxiCompany(supabase, name)
      await setTaxiCompanyLinkActive(supabase, hotelId, created.id, true)
      setNewCompanyName('')
      await load()
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setAddingCompany(false)
    }
  }

  async function removeCompany(company: ActiveTaxiCompany) {
    try {
      setError(null)
      await setTaxiCompanyLinkActive(supabase, hotelId, company.id, false)
      await load()
      pushUndo({
        message: `${company.name} rimossa.`,
        undo: async () => {
          await setTaxiCompanyLinkActive(supabase, hotelId, company.id, true)
          await load()
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }

  async function submitTerms(event: FormEvent<HTMLFormElement>, company: ActiveTaxiCompany) {
    event.preventDefault()
    const previous = company.terms
    setError(null)
    try {
      await saveTaxiCompanyTerms(supabase, company.id, hotelId, company.terms)
      await load()
      pushUndo({
        message: `Accordo commerciale di ${company.name} aggiornato.`,
        undo: async () => {
          await saveTaxiCompanyTerms(supabase, company.id, hotelId, previous)
          await load()
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }

  function updateTermsDraft(companyId: string, patch: Partial<TaxiCompanyTerms>) {
    setActive((prev) => prev?.map((c) => (c.id === companyId ? { ...c, terms: { ...c.terms, ...patch } } : c)) ?? null)
  }

  function openCreateUserForm(companyId: string) {
    setCreatingUserFor(companyId)
    setUserCreateMode('credentials')
    setCredentialsForm(EMPTY_CREDENTIALS_FORM)
    setInviteForm(EMPTY_INVITE_FORM)
    setUserError(null)
    setInviteSentFor(null)
  }

  async function submitCredentials(event: FormEvent<HTMLFormElement>, companyId: string) {
    event.preventDefault()
    setUserCreating(true)
    setUserError(null)
    try {
      await createServicePartnerUserCredentials(supabase, companyId, credentialsForm.fullName.trim(), credentialsForm.email.trim(), credentialsForm.password)
      setCreatingUserFor(null)
      await load()
    } catch (cause) {
      setUserError(readableTransfersError(cause))
    } finally {
      setUserCreating(false)
    }
  }

  async function submitInvite(event: FormEvent<HTMLFormElement>, companyId: string) {
    event.preventDefault()
    setUserCreating(true)
    setUserError(null)
    try {
      await inviteServicePartnerUser(supabase, companyId, inviteForm.fullName.trim(), inviteForm.email.trim())
      setInviteSentFor(companyId)
      setInviteForm(EMPTY_INVITE_FORM)
    } catch (cause) {
      setUserError(readableTransfersError(cause))
    } finally {
      setUserCreating(false)
    }
  }

  async function toggleUserActive(user: ServicePartnerUser) {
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
      setError(readableTransfersError(cause))
    }
  }

  return (
    <div className="page-stack">
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}

      <section className="shell-card">
        <div className="section-heading" style={{ padding: '16px 20px 0' }}>
          <h2>Compagnie taxi</h2>
          <p>
            {active === null ? 'Le compagnie attive contemporaneamente per questa struttura, tra cui scegliere a chi assegnare ogni transfer.'
              : active.length === 0 ? 'Nessuna compagnia attiva per questa struttura.'
              : `${active.length} ${active.length === 1 ? 'compagnia attiva' : 'compagnie attive'} per questa struttura.`}
          </p>
        </div>
        <div style={{ padding: '16px 20px 20px', display: 'grid', gap: 16 }}>
          {active === null ? (
            <p className="muted">Caricamento…</p>
          ) : active.length === 0 ? (
            <p className="muted">Nessuna compagnia attiva. Aggiungine una qui sotto.</p>
          ) : null}

          {canManage ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <label className="form-field" style={{ flex: '1 1 220px', margin: 0 }}><span>Aggiungi compagnia esistente</span>
                <Select id="taxi-company-add-existing" name="taxi_company_add" value={addingExistingId} onChange={(v) => void addExisting(v)} disabled={unlinkedCompanies.length === 0}>
                  <option value="">{unlinkedCompanies.length === 0 ? '— Nessun\'altra compagnia —' : '— Scegli —'}</option>
                  {unlinkedCompanies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
                </Select>
              </label>
              <form onSubmit={createAndAdd} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flex: '1 1 260px' }}>
                <label className="form-field" style={{ flex: 1, margin: 0 }}><span>Nuova compagnia</span>
                  <input value={newCompanyName} onChange={(e) => setNewCompanyName(e.target.value)} placeholder="Nome compagnia taxi" maxLength={120} />
                </label>
                <Button type="submit" variant="secondary" disabled={addingCompany || !newCompanyName.trim()}>{addingCompany ? 'Creazione…' : 'Crea e aggiungi'}</Button>
              </form>
            </div>
          ) : null}
        </div>
      </section>

      {(active ?? []).map((company) => {
        const companyUsers = usersByCompany[company.id] ?? []
        return (
          <section className="shell-card" key={company.id}>
            <div className="section-heading" style={{ padding: '16px 20px 0' }}>
              <h2>{company.name}</h2>
              {canManage ? (
                <button type="button" className="dining-activity-btn" title={`Rimuovi ${company.name}`} aria-label={`Rimuovi ${company.name}`} onClick={() => void removeCompany(company)}><Trash2 size={15} /></button>
              ) : null}
            </div>

            <form onSubmit={(e) => void submitTerms(e, company)} style={{ padding: '16px 20px 20px', display: 'grid', gap: 16 }}>
              <div className="dining-field-grid">
                <label className="form-field"><span>Tipo provvigione</span>
                  <Select id={`transfer-commission-type-${company.id}`} name="commission_type" value={company.terms.commission_type} onChange={(v) => updateTermsDraft(company.id, { commission_type: v as CommissionType })} disabled={!canManage}>
                    {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>
                <label className="form-field"><span>Calcolata</span>
                  <Select id={`transfer-commission-basis-${company.id}`} name="commission_basis" value={company.terms.commission_basis} onChange={(v) => updateTermsDraft(company.id, { commission_basis: v as CommissionBasis })} disabled={!canManage}>
                    {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>
                <label className="form-field">
                  <span>Provvigione {company.terms.commission_type === 'percentage' ? '(%)' : '(€)'}</span>
                  <input
                    type="number" min={0} max={company.terms.commission_type === 'percentage' ? 100 : undefined} step="0.01"
                    value={company.terms.commission_rate ?? ''}
                    onChange={(e) => updateTermsDraft(company.id, { commission_rate: e.target.value ? Number(e.target.value) : null })}
                    disabled={!canManage}
                  />
                </label>
                <label className="form-field span2"><span>Note</span>
                  <textarea rows={2} maxLength={500} value={company.terms.booking_notes ?? ''} onChange={(e) => updateTermsDraft(company.id, { booking_notes: e.target.value || null })} disabled={!canManage} />
                </label>
              </div>
              {canManage ? <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Button type="submit" variant="primary">Salva</Button></div> : null}
            </form>

            <div className="section-heading" style={{ padding: '0 20px' }}>
              <h3 style={{ fontSize: 14 }}>Account partner{companyUsers.length > 0 ? ` · ${companyUsers.length}` : ''}</h3>
            </div>
            <div style={{ padding: '10px 20px 20px', display: 'grid', gap: 12 }}>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {companyUsers.length === 0 ? (
                  <li className="muted">Nessun account creato.</li>
                ) : (
                  companyUsers.map((user) => (
                    <li key={user.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span>{user.full_name}{!user.active ? ' · disattivato' : ''}</span>
                      {canManage ? (
                        <Button variant="secondary" size="sm" onClick={() => void toggleUserActive(user)}>
                          {user.active ? 'Disattiva' : 'Riattiva'}
                        </Button>
                      ) : null}
                    </li>
                  ))
                )}
              </ul>

              {canManage ? (
                creatingUserFor === company.id ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <Tabs
                      aria-label="Modalità di creazione account"
                      items={[
                        { value: 'credentials', label: 'Credenziali' },
                        { value: 'email', label: 'Invito email' },
                      ]}
                      value={userCreateMode}
                      onValueChange={(next) => { setUserCreateMode(next as typeof userCreateMode); setUserError(null) }}
                    />
                    {userCreateMode === 'credentials' ? (
                      <form onSubmit={(e) => void submitCredentials(e, company.id)} style={{ display: 'grid', gap: 8 }}>
                        <input required autoComplete="off" placeholder="Nome e cognome" value={credentialsForm.fullName} onChange={(e) => setCredentialsForm((f) => ({ ...f, fullName: e.target.value }))} />
                        <input required type="email" autoComplete="off" placeholder="Email" value={credentialsForm.email} onChange={(e) => setCredentialsForm((f) => ({ ...f, email: e.target.value }))} />
                        <input required type="password" autoComplete="new-password" minLength={8} maxLength={72} placeholder="Password (min. 8 caratteri)" value={credentialsForm.password} onChange={(e) => setCredentialsForm((f) => ({ ...f, password: e.target.value }))} />
                        {userError ? <p className="form-error" role="alert">{userError}</p> : null}
                        <div style={{ display: 'flex', gap: 8 }}>
                          <Button type="submit" disabled={userCreating}>{userCreating ? 'Creazione…' : 'Crea account'}</Button>
                          <Button type="button" variant="ghost" onClick={() => setCreatingUserFor(null)}>Annulla</Button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={(e) => void submitInvite(e, company.id)} style={{ display: 'grid', gap: 8 }}>
                        <input required autoComplete="off" placeholder="Nome e cognome" value={inviteForm.fullName} onChange={(e) => setInviteForm((f) => ({ ...f, fullName: e.target.value }))} />
                        <input required type="email" autoComplete="off" placeholder="Email" value={inviteForm.email} onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))} />
                        {userError ? <p className="form-error" role="alert">{userError}</p> : null}
                        {inviteSentFor === company.id ? <p className="dining-visibility-note" style={{ marginBottom: 0 }}>Invito inviato.</p> : null}
                        <div style={{ display: 'flex', gap: 8 }}>
                          <Button type="submit" disabled={userCreating || !inviteForm.fullName.trim() || !inviteForm.email.trim()}>{userCreating ? 'Invio…' : 'Invia invito'}</Button>
                          <Button type="button" variant="ghost" onClick={() => setCreatingUserFor(null)}>Annulla</Button>
                        </div>
                      </form>
                    )}
                  </div>
                ) : (
                  <Button variant="secondary" onClick={() => openCreateUserForm(company.id)}>+ Crea account</Button>
                )
              ) : null}
            </div>
          </section>
        )
      })}

      <HotelPartnerConnections hotelId={hotelId} canManage={canManage} kind="taxi_company" />
    </div>
  )
}
