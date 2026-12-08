import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, useUndo } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { createServicePartnerUserCredentials, setServicePartnerUserActive } from '../dining/api'
import { COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS } from '../dining/types'
import type { CommissionBasis, CommissionType, ServicePartnerUser } from '../dining/types'
import {
  createTaxiCompany, getPrimaryTaxiCompanyId, getTaxiCompanyTerms, listTaxiCompanies,
  saveTaxiCompanyTerms, setPrimaryTaxiCompany, type TaxiCompanyOption, type TaxiCompanyTerms,
} from './api'
import { readableTransfersError } from './readableTransfersError'

interface SettingsTabProps {
  hotelId: string
  canManage: boolean
}

const EMPTY_TERMS: TaxiCompanyTerms = { commission_rate: null, commission_type: 'percentage', commission_basis: 'per_guest', booking_notes: null }
const EMPTY_USER_FORM = { fullName: '', email: '', password: '' }

// Unlike Dining's/Experiences' PartnerAccountsSection (one hotel can link
// to several partners, one per listing), a hotel has exactly ONE taxi
// company -- hotels.primary_taxi_company_id. So this tab is a single
// picker + a single terms form + a single account list, not a `.map()`
// over several partners.
export function SettingsTab({ hotelId, canManage }: SettingsTabProps) {
  const [companies, setCompanies] = useState<TaxiCompanyOption[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [terms, setTerms] = useState<TaxiCompanyTerms>(EMPTY_TERMS)
  const [users, setUsers] = useState<ServicePartnerUser[]>([])
  const [error, setError] = useState<string | null>(null)
  const [savingTerms, setSavingTerms] = useState(false)
  const [newCompanyName, setNewCompanyName] = useState('')
  const [creatingCompany, setCreatingCompany] = useState(false)
  const [creatingUser, setCreatingUser] = useState(false)
  const [userForm, setUserForm] = useState(EMPTY_USER_FORM)
  const [userCreating, setUserCreating] = useState(false)
  const [userError, setUserError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const [companyList, primaryId] = await Promise.all([
        listTaxiCompanies(supabase),
        getPrimaryTaxiCompanyId(supabase, hotelId),
      ])
      setCompanies(companyList)
      setSelectedId(primaryId)
      if (primaryId) {
        const [termsRow, { data: userRows, error: usersError }] = await Promise.all([
          getTaxiCompanyTerms(supabase, primaryId, hotelId),
          supabase.from('service_partner_users').select('id, full_name, active, created_at').eq('service_partner_id', primaryId).order('created_at'),
        ])
        if (usersError) throw usersError
        setTerms(termsRow ?? EMPTY_TERMS)
        setUsers((userRows ?? []) as ServicePartnerUser[])
      } else {
        setTerms(EMPTY_TERMS)
        setUsers([])
      }
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  async function pickCompany(id: string) {
    const previous = selectedId
    try {
      setError(null)
      await setPrimaryTaxiCompany(supabase, hotelId, id || null)
      await load()
      pushUndo({
        message: 'Compagnia taxi aggiornata.',
        undo: async () => {
          await setPrimaryTaxiCompany(supabase, hotelId, previous)
          await load()
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }

  async function createAndPick(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newCompanyName.trim()
    if (!name) return
    setCreatingCompany(true)
    setError(null)
    try {
      const created = await createTaxiCompany(supabase, name)
      await setPrimaryTaxiCompany(supabase, hotelId, created.id)
      setNewCompanyName('')
      await load()
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setCreatingCompany(false)
    }
  }

  async function submitTerms(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedId) return
    const previous = terms
    setSavingTerms(true)
    setError(null)
    try {
      await saveTaxiCompanyTerms(supabase, selectedId, hotelId, terms)
      await load()
      pushUndo({
        message: 'Accordo commerciale aggiornato.',
        undo: async () => {
          await saveTaxiCompanyTerms(supabase, selectedId, hotelId, previous)
          await load()
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setSavingTerms(false)
    }
  }

  async function submitNewUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedId) return
    setUserCreating(true)
    setUserError(null)
    try {
      await createServicePartnerUserCredentials(supabase, selectedId, userForm.fullName.trim(), userForm.email.trim(), userForm.password)
      setCreatingUser(false)
      setUserForm(EMPTY_USER_FORM)
      await load()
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
          <h2>Compagnia taxi</h2>
          <p>La compagnia che riceve e gestisce le richieste di transfer di questa struttura.</p>
        </div>
        <div style={{ padding: '16px 20px 20px', display: 'grid', gap: 16 }}>
          {companies === null ? (
            <p className="muted">Caricamento…</p>
          ) : (
            <label className="form-field"><span>Compagnia attuale</span>
              <Select id="taxi-company-picker" name="taxi_company" value={selectedId ?? ''} onChange={(v) => void pickCompany(v)} disabled={!canManage}>
                <option value="">— Nessuna —</option>
                {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
              </Select>
            </label>
          )}
          {canManage ? (
            <form onSubmit={createAndPick} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <label className="form-field" style={{ flex: 1, margin: 0 }}><span>Nuova compagnia</span>
                <input value={newCompanyName} onChange={(e) => setNewCompanyName(e.target.value)} placeholder="Nome compagnia taxi" maxLength={120} />
              </label>
              <Button type="submit" variant="secondary" disabled={creatingCompany || !newCompanyName.trim()}>{creatingCompany ? 'Creazione…' : 'Crea e seleziona'}</Button>
            </form>
          ) : null}
        </div>
      </section>

      {selectedId ? (
        <>
          <section className="shell-card">
            <div className="section-heading" style={{ padding: '16px 20px 0' }}>
              <h2>Accordo commerciale</h2>
              <p>La provvigione concordata con questa compagnia taxi.</p>
            </div>
            <form onSubmit={submitTerms} style={{ padding: '16px 20px 20px', display: 'grid', gap: 16 }}>
              <div className="dining-field-grid">
                <label className="form-field"><span>Tipo provvigione</span>
                  <Select id="transfer-commission-type" name="commission_type" value={terms.commission_type} onChange={(v) => setTerms((t) => ({ ...t, commission_type: v as CommissionType }))} disabled={!canManage}>
                    {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>
                <label className="form-field"><span>Calcolata</span>
                  <Select id="transfer-commission-basis" name="commission_basis" value={terms.commission_basis} onChange={(v) => setTerms((t) => ({ ...t, commission_basis: v as CommissionBasis }))} disabled={!canManage}>
                    {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>
                <label className="form-field">
                  <span>Provvigione {terms.commission_type === 'percentage' ? '(%)' : '(€)'}</span>
                  <input
                    type="number" min={0} max={terms.commission_type === 'percentage' ? 100 : undefined} step="0.01"
                    value={terms.commission_rate ?? ''}
                    onChange={(e) => setTerms((t) => ({ ...t, commission_rate: e.target.value ? Number(e.target.value) : null }))}
                    disabled={!canManage}
                  />
                </label>
                <label className="form-field span2"><span>Note</span>
                  <textarea rows={2} maxLength={500} value={terms.booking_notes ?? ''} onChange={(e) => setTerms((t) => ({ ...t, booking_notes: e.target.value || null }))} disabled={!canManage} />
                </label>
              </div>
              {canManage ? <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Button type="submit" variant="primary" disabled={savingTerms}>{savingTerms ? 'Salvataggio…' : 'Salva'}</Button></div> : null}
            </form>
          </section>

          <section className="shell-card">
            <div className="section-heading" style={{ padding: '16px 20px 0' }}>
              <h2>Account operatori</h2>
              <p>Gli account con cui lo staff della compagnia taxi accede a Homisuite Partner per gestire i transfer.</p>
            </div>
            <div style={{ padding: '16px 20px 20px', display: 'grid', gap: 12 }}>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {users.length === 0 ? (
                  <li className="muted">Nessun account creato.</li>
                ) : (
                  users.map((user) => (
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
                creatingUser ? (
                  <form onSubmit={submitNewUser} style={{ display: 'grid', gap: 8 }}>
                    <input required placeholder="Nome e cognome" value={userForm.fullName} onChange={(e) => setUserForm((f) => ({ ...f, fullName: e.target.value }))} />
                    <input required type="email" placeholder="Email" value={userForm.email} onChange={(e) => setUserForm((f) => ({ ...f, email: e.target.value }))} />
                    <input required type="password" minLength={8} maxLength={72} placeholder="Password (min. 8 caratteri)" value={userForm.password} onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))} />
                    {userError ? <p className="form-error" role="alert">{userError}</p> : null}
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button type="submit" disabled={userCreating}>{userCreating ? 'Creazione…' : 'Crea account'}</Button>
                      <Button type="button" variant="ghost" onClick={() => setCreatingUser(false)}>Annulla</Button>
                    </div>
                  </form>
                ) : (
                  <Button variant="secondary" onClick={() => { setCreatingUser(true); setUserError(null) }}>+ Crea account</Button>
                )
              ) : null}
            </div>
          </section>
        </>
      ) : null}
    </div>
  )
}
