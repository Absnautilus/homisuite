import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, Tabs } from '@homisuite/ui'
import { useUndo } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { PartnerDirectorySearch } from '../partnerDirectory/PartnerDirectorySearch'
import { PartnerOperatorSlideOver } from '../partnerDirectory/PartnerOperatorSlideOver'
import { PartnerRequestsList } from '../partnerDirectory/PartnerRequestsList'
import { COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS } from '../dining/types'
import type { CommissionBasis, CommissionType } from '../dining/types'
import {
  createTaxiCompany, listActiveTaxiCompaniesForHotel, listTaxiCompanies, saveTaxiCompanyTerms,
  setTaxiCompanyLinkActive, type ActiveTaxiCompany, type TaxiCompanyOption, type TaxiCompanyTerms,
} from './api'
import { readableTransfersError } from './readableTransfersError'

interface PartnerTabProps {
  hotelId: string
  canManage: boolean
}

// Two subnav views -- settled operators vs. pending requests -- instead of
// one page with everything stacked (operators, search, requests,
// negotiation) that made a pending request easy to miss among established
// companies. Each operator's own commercial terms/account management now
// live in PartnerOperatorSlideOver, reached by clicking that operator's
// row, rather than inline in a growing per-company card.
export function PartnerTab({ hotelId, canManage }: PartnerTabProps) {
  const [subTab, setSubTab] = useState<'partner' | 'scopri' | 'richieste'>('partner')
  const [active, setActive] = useState<ActiveTaxiCompany[] | null>(null)
  const [allCompanies, setAllCompanies] = useState<TaxiCompanyOption[]>([])
  const [error, setError] = useState<string | null>(null)
  const [newCompanyName, setNewCompanyName] = useState('')
  const [addingExistingId, setAddingExistingId] = useState('')
  const [addingCompany, setAddingCompany] = useState(false)
  const [managingCompany, setManagingCompany] = useState<ActiveTaxiCompany | null>(null)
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
      setManagingCompany((current) => (current && current.id === company.id ? { ...current, terms: company.terms } : current))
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
    setManagingCompany((current) => (current && current.id === companyId ? { ...current, terms: { ...current.terms, ...patch } } : current))
  }

  return (
    <div className="page-stack">
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}

      <Tabs
        aria-label="Sezioni Partner Transfer"
        items={[
          { value: 'partner', label: 'Partner' },
          { value: 'scopri', label: 'Scopri' },
          { value: 'richieste', label: 'Richieste' },
        ]}
        value={subTab}
        onValueChange={(next) => setSubTab(next as typeof subTab)}
      />

      {subTab === 'richieste' ? (
        <section className="shell-card">
          <div className="section-heading" style={{ padding: '16px 20px 0' }}>
            <h2>Richieste di collaborazione</h2>
            <p>Inviti ricevuti da compagnie taxi, e lo stato di quelli che hai inviato tu.</p>
          </div>
          <div style={{ padding: '16px 20px 20px' }}>
            <PartnerRequestsList hotelId={hotelId} kind="taxi_company" />
          </div>
        </section>
      ) : subTab === 'scopri' ? (
        <section className="shell-card">
          <div className="section-heading" style={{ padding: '16px 20px 0' }}>
            <h2>Scopri nuovi partner</h2>
            <p>Tutte le compagnie taxi disponibili, con filtro e ricerca per nome.</p>
          </div>
          <div style={{ padding: '16px 20px 20px' }}>
            <PartnerDirectorySearch hotelId={hotelId} kind="taxi_company" onInvited={() => void load()} />
          </div>
        </section>
      ) : (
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
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {active.map((company) => (
                  <li key={company.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span>{company.name}</span>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <Button variant="secondary" size="sm" onClick={() => setManagingCompany(company)}>Gestisci</Button>
                      {canManage ? (
                        <button type="button" className="dining-activity-btn" title={`Rimuovi ${company.name}`} aria-label={`Rimuovi ${company.name}`} onClick={() => void removeCompany(company)}><Trash2 size={15} /></button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}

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
      )}

      {managingCompany ? (
        <PartnerOperatorSlideOver
          open
          onClose={() => setManagingCompany(null)}
          hotelId={hotelId}
          kind="taxi_company"
          servicePartnerId={managingCompany.id}
          partnerName={managingCompany.name}
          canManage={canManage}
          directTermsForm={
            <form onSubmit={(e) => void submitTerms(e, managingCompany)} style={{ display: 'grid', gap: 16 }}>
              <div className="dining-field-grid">
                <label className="form-field"><span>Tipo provvigione</span>
                  <Select id={`transfer-commission-type-${managingCompany.id}`} name="commission_type" value={managingCompany.terms.commission_type} onChange={(v) => updateTermsDraft(managingCompany.id, { commission_type: v as CommissionType })} disabled={!canManage}>
                    {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>
                <label className="form-field"><span>Calcolata</span>
                  <Select id={`transfer-commission-basis-${managingCompany.id}`} name="commission_basis" value={managingCompany.terms.commission_basis} onChange={(v) => updateTermsDraft(managingCompany.id, { commission_basis: v as CommissionBasis })} disabled={!canManage}>
                    {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>
                <label className="form-field">
                  <span>Provvigione {managingCompany.terms.commission_type === 'percentage' ? '(%)' : '(€)'}</span>
                  <input
                    type="number" min={0} max={managingCompany.terms.commission_type === 'percentage' ? 100 : undefined} step="0.01"
                    value={managingCompany.terms.commission_rate ?? ''}
                    onChange={(e) => updateTermsDraft(managingCompany.id, { commission_rate: e.target.value ? Number(e.target.value) : null })}
                    disabled={!canManage}
                  />
                </label>
                <label className="form-field span2"><span>Note</span>
                  <textarea rows={2} maxLength={500} value={managingCompany.terms.booking_notes ?? ''} onChange={(e) => updateTermsDraft(managingCompany.id, { booking_notes: e.target.value || null })} disabled={!canManage} />
                </label>
              </div>
              {canManage ? <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Button type="submit" variant="primary">Salva</Button></div> : null}
            </form>
          }
        />
      ) : null}
    </div>
  )
}
