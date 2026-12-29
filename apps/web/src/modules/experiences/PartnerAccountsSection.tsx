import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Tabs } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { PartnerDirectorySearch } from '../partnerDirectory/PartnerDirectorySearch'
import { PartnerOperatorSlideOver } from '../partnerDirectory/PartnerOperatorSlideOver'
import { PartnerRequestsList } from '../partnerDirectory/PartnerRequestsList'
import { createServicePartner } from '../dining/api'
import type { ServicePartnerWithContext } from '../dining/types'
import { listServicePartnersForHotel } from './api'
import { readableExperiencesError } from './readableExperiencesError'

interface PartnerAccountsSectionProps {
  hotelId: string
  canManage: boolean
}

// Same shape as Dining's own PartnerAccountsSection -- see its header
// comment for the reasoning (account management/negotiation live in
// PartnerOperatorSlideOver now, reached via "Gestisci"; createServicePartner
// is generic across service_partners.kind; only the listing query,
// Experiences' own listServicePartnersForHotel joining through
// `experiences` instead of `restaurants`, is module-specific here).
export function PartnerAccountsSection({ hotelId, canManage }: PartnerAccountsSectionProps) {
  const [subTab, setSubTab] = useState<'partner' | 'scopri' | 'richieste'>('partner')
  const [partners, setPartners] = useState<ServicePartnerWithContext[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newPartnerName, setNewPartnerName] = useState('')
  const [creatingPartner, setCreatingPartner] = useState(false)
  const [partnerError, setPartnerError] = useState<string | null>(null)
  const [managingPartner, setManagingPartner] = useState<ServicePartnerWithContext | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      setPartners(await listServicePartnersForHotel(supabase, hotelId))
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  async function submitNewPartner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newPartnerName.trim()
    if (!name) return
    setCreatingPartner(true)
    setPartnerError(null)
    try {
      await createServicePartner(supabase, 'experience_operator', name)
      setNewPartnerName('')
      await load()
    } catch (cause) {
      setPartnerError(readableExperiencesError(cause))
    } finally {
      setCreatingPartner(false)
    }
  }

  return (
    <div className="page-stack">
      <Tabs
        aria-label="Sezioni Partner Esperienze"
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
            <p>Inviti ricevuti da operatori partner, e lo stato di quelli che hai inviato tu.</p>
          </div>
          <div style={{ padding: '16px 20px 20px' }}>
            <PartnerRequestsList hotelId={hotelId} kind="experience_operator" />
          </div>
        </section>
      ) : subTab === 'scopri' ? (
        <section className="shell-card">
          <div className="section-heading" style={{ padding: '16px 20px 0' }}>
            <h2>Scopri nuovi partner</h2>
            <p>Tutti gli operatori partner disponibili, con filtro e ricerca per nome.</p>
          </div>
          <div style={{ padding: '16px 20px 20px' }}>
            <PartnerDirectorySearch hotelId={hotelId} kind="experience_operator" onInvited={() => void load()} />
          </div>
        </section>
      ) : (
        <section className="shell-card">
          <div className="section-heading" style={{ padding: '16px 20px 0' }}>
            <h2>Operatori partner</h2>
            <p>
              {partners === null ? "Gli account con cui lo staff dell'operatore partner accede a Homisuite Partner per gestire le prenotazioni."
                : partners.length === 0 ? 'Nessun operatore partner creato finora.'
                : `${partners.length} ${partners.length === 1 ? 'operatore partner' : 'operatori partner'}.`}
            </p>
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
            ) : partners.length === 0 ? null : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {partners.map((partner) => (
                  <li key={partner.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      {partner.name}
                      <span className="muted" style={{ fontSize: 12, marginLeft: 8 }}>
                        {partner.restaurantNames.length > 0 ? partner.restaurantNames.join(', ') : 'Non ancora collegato a nessuna esperienza'}
                      </span>
                    </span>
                    <Button variant="secondary" size="sm" onClick={() => setManagingPartner(partner)}>Gestisci</Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {managingPartner ? (
        <PartnerOperatorSlideOver
          open
          onClose={() => setManagingPartner(null)}
          hotelId={hotelId}
          kind="experience_operator"
          servicePartnerId={managingPartner.id}
          partnerName={managingPartner.name}
          canManage={canManage}
        />
      ) : null}
    </div>
  )
}
