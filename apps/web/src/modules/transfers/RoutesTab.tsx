import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Modal, useUndo } from '@homisuite/ui'
import { MapPin, Pencil, Plus } from 'lucide-react'
import { useConfirm } from '../../components/ConfirmDialog'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Switch } from '../../components/Switch'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { createRoute, deleteRoute, EMPTY_PRICE_TIERS, listActiveTaxiCompaniesForHotel, listRoutes, restoreRoute, subscribeToRoutes, updateRoute, type ActiveTaxiCompany, type RouteInput } from './api'
import { TRANSFER_PAX_BANDS, TRANSFER_POINT_CATEGORY_LABELS, TRANSFER_VEHICLE_TYPE_LABELS } from './types'
import type { TransferCommissionBasis, TransferCommissionType, TransferPriceTiers, TransferRoute, TransferVehicleType } from './types'
import { COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS } from '../dining/types'
import { readableTransfersError } from './readableTransfersError'

interface RoutesTabProps {
  hotelId: string
  canManage: boolean
}

export function RoutesTab({ hotelId, canManage }: RoutesTabProps) {
  const [routes, setRoutes] = useState<TransferRoute[]>([])
  const [activeCompanies, setActiveCompanies] = useState<ActiveTaxiCompany[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<TransferRoute | 'new' | null>(null)
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextRoutes, nextActiveCompanies] = await Promise.all([
        listRoutes(supabase, hotelId),
        listActiveTaxiCompaniesForHotel(supabase, hotelId),
      ])
      setRoutes(nextRoutes)
      setActiveCompanies(nextActiveCompanies)
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    return subscribeToRoutes(supabase, hotelId, () => void load())
  }, [hotelId, load])

  async function toggleActive(route: TransferRoute) {
    const wasActive = route.active
    setRoutes((current) => current.map((r) => r.id === route.id ? { ...r, active: !r.active } : r))
    try {
      await updateRoute(supabase, route.id, { active: !wasActive })
      pushUndo({
        message: `"${route.point_label}" ${wasActive ? 'nascosta' : 'resa visibile'}.`,
        undo: async () => {
          await updateRoute(supabase, route.id, { active: wasActive })
          await load()
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
      await load()
    }
  }

  async function onDelete(route: TransferRoute) {
    const confirmed = await confirm({
      title: 'Eliminare la tratta?',
      description: `"${route.point_label}" verrà rimossa dal catalogo.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    try {
      await deleteRoute(supabase, route.id)
      await load()
      pushUndo({
        message: `Tratta "${route.point_label}" eliminata.`,
        undo: async () => {
          await restoreRoute(supabase, route)
          await load()
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }

  return (
    <>
    <FullscreenableCard label="Tratte e tariffe">
      <div className="section-heading split">
        <div><h2>Tratte e tariffe</h2><p>I punti di arrivo/partenza che gli ospiti possono scegliere, con le tariffe giorno/notte per numero di persone.</p></div>
        {canManage ? <button className="secondary-action" type="button" onClick={() => setEditing('new')}><Plus size={16} /> Nuova tratta</button> : null}
      </div>
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      <div>
        {routes.map((route) => (
          <div className="dining-cat-row" key={route.id} onClick={() => canManage && setEditing(route)}>
            <div className="dining-rest-thumb"><MapPin size={16} /></div>
            <div className="dining-rest-main">
              <strong>{route.point_label}{canManage ? <Pencil size={12} aria-hidden="true" /> : null}</strong>
              <span className="muted" style={{ fontSize: 12 }}>{TRANSFER_POINT_CATEGORY_LABELS[route.point_category]}{route.transfer_mode ? ` · ${route.transfer_mode}` : ''}{route.vehicle_type ? ` · ${TRANSFER_VEHICLE_TYPE_LABELS[route.vehicle_type]}` : ''}</span>
            </div>
            <div className="dining-switch-cell" onClick={canManage ? (event) => event.stopPropagation() : undefined}>
              <Switch checked={route.active} onChange={() => void toggleActive(route)} aria-label={`Visibile — ${route.point_label}`} disabled={!canManage} />
            </div>
          </div>
        ))}
        {!loading && routes.length === 0 ? <p className="muted dining-empty-hint">Nessuna tratta creata.</p> : null}
      </div>
    </FullscreenableCard>
      <RouteModal
        route={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => { setEditing(null); await load() }}
        onRefresh={load}
        onDelete={onDelete}
        hotelId={hotelId}
        activeCompanies={activeCompanies}
      />
      {confirmDialog}
    </>
  )
}

function PriceGrid({ tiers, onChange }: { tiers: TransferPriceTiers; onChange: (next: TransferPriceTiers) => void }) {
  function setPrice(period: 'day' | 'night', band: string, raw: string) {
    const value = raw === '' ? undefined : Number(raw)
    const nextPeriod = { ...tiers[period] }
    if (value === undefined || Number.isNaN(value)) {
      delete nextPeriod[band as keyof typeof nextPeriod]
    } else {
      nextPeriod[band as keyof typeof nextPeriod] = value
    }
    onChange({ ...tiers, [period]: nextPeriod })
  }

  return (
    <div className="form-field span2">
      <span>Tariffe (€) per numero di persone</span>
      <div className="dining-grid-wrap" style={{ marginTop: 6 }}>
        <table className="dining-dense">
          <thead>
            <tr>
              <th></th>
              {TRANSFER_PAX_BANDS.map((band) => <th key={band}>{band === '1-4' ? '1-4 pax' : band === '8' ? '8+ pax' : `${band} pax`}</th>)}
            </tr>
          </thead>
          <tbody>
            {(['day', 'night'] as const).map((period) => (
              <tr key={period}>
                <td>{period === 'day' ? 'Giorno' : 'Notte (22-7)'}</td>
                {TRANSFER_PAX_BANDS.map((band) => (
                  <td key={band}>
                    <input
                      type="number" min={0} step="0.01" className="dining-priority-input"
                      value={tiers[period][band] ?? ''}
                      onChange={(e) => setPrice(period, band, e.target.value)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function RouteModal({ route, hotelId, onClose, onSaved, onRefresh, onDelete, activeCompanies }: {
  route: TransferRoute | 'new' | null
  hotelId: string
  onClose: () => void
  onSaved: () => Promise<void>
  onRefresh: () => Promise<void>
  onDelete: (route: TransferRoute) => Promise<void>
  activeCompanies: ActiveTaxiCompany[]
}) {
  const pushUndo = useUndo()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pointCategory, setPointCategory] = useState<TransferRoute['point_category']>('other')
  const [tiers, setTiers] = useState<TransferPriceTiers>(EMPTY_PRICE_TIERS)
  const [includedBagsPersonal, setIncludedBagsPersonal] = useState(0)
  const [includedBagsCabin, setIncludedBagsCabin] = useState(0)
  const [includedBagsStandard, setIncludedBagsStandard] = useState(0)
  const [includedBagsLarge, setIncludedBagsLarge] = useState(0)
  const [extraBagPrice, setExtraBagPrice] = useState('')
  const [cancellationPolicy, setCancellationPolicy] = useState('')
  const [vehicleType, setVehicleType] = useState<TransferVehicleType | ''>('')
  const [commissionType, setCommissionType] = useState<TransferCommissionType | ''>('')
  const [commissionBasis, setCommissionBasis] = useState<TransferCommissionBasis>('total')
  const [commissionRate, setCommissionRate] = useState('')
  const [defaultTaxiCompanyId, setDefaultTaxiCompanyId] = useState('')
  const existing = route && route !== 'new' ? route : null

  useEffect(() => {
    if (!route) return
    setSaving(false)
    setError(null)
    setPointCategory(existing?.point_category ?? 'other')
    setTiers(existing?.price_tiers ?? EMPTY_PRICE_TIERS)
    setIncludedBagsPersonal(existing?.included_bags_personal ?? 0)
    setIncludedBagsCabin(existing?.included_bags_cabin ?? 0)
    setIncludedBagsStandard(existing?.included_bags_standard ?? 0)
    setIncludedBagsLarge(existing?.included_bags_large ?? 0)
    setExtraBagPrice(existing?.extra_bag_price != null ? String(existing.extra_bag_price) : '')
    setCancellationPolicy(existing?.cancellation_policy ?? '')
    setVehicleType(existing?.vehicle_type ?? '')
    setCommissionType(existing?.commission_type ?? '')
    setCommissionBasis(existing?.commission_basis ?? 'total')
    setCommissionRate(existing?.commission_rate != null ? String(existing.commission_rate) : '')
    setDefaultTaxiCompanyId(existing?.default_taxi_company_id ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const form = new FormData(event.currentTarget)
      const base: RouteInput = {
        point_label: String(form.get('point_label')),
        point_category: pointCategory,
        transfer_mode: String(form.get('transfer_mode') || '') || null,
        description_arrival: null,
        description_departure: null,
        duration_minutes: form.get('duration_minutes') ? Number(form.get('duration_minutes')) : null,
        price_tiers: tiers,
        included_bags_personal: includedBagsPersonal,
        included_bags_cabin: includedBagsCabin,
        included_bags_standard: includedBagsStandard,
        included_bags_large: includedBagsLarge,
        extra_bag_price: extraBagPrice === '' ? null : Number(extraBagPrice),
        cancellation_policy: cancellationPolicy.trim() === '' ? null : cancellationPolicy.trim(),
        vehicle_type: vehicleType || null,
        commission_type: commissionType || null,
        commission_basis: commissionType ? commissionBasis : null,
        commission_rate: commissionType && commissionRate !== '' ? Number(commissionRate) : null,
        default_taxi_company_id: defaultTaxiCompanyId || null,
      }
      if (existing) {
        await updateRoute(supabase, existing.id, base)
        pushUndo({
          message: `Tratta "${existing.point_label}" aggiornata.`,
          undo: async () => {
            await updateRoute(supabase, existing.id, {
              point_label: existing.point_label,
              point_category: existing.point_category,
              transfer_mode: existing.transfer_mode,
              description_arrival: existing.description_arrival,
              description_departure: existing.description_departure,
              duration_minutes: existing.duration_minutes,
              price_tiers: existing.price_tiers,
              included_bags_personal: existing.included_bags_personal,
              included_bags_cabin: existing.included_bags_cabin,
              included_bags_standard: existing.included_bags_standard,
              included_bags_large: existing.included_bags_large,
              extra_bag_price: existing.extra_bag_price,
              cancellation_policy: existing.cancellation_policy,
              vehicle_type: existing.vehicle_type,
              commission_type: existing.commission_type,
              commission_basis: existing.commission_basis,
              commission_rate: existing.commission_rate,
              default_taxi_company_id: existing.default_taxi_company_id,
            })
            await onRefresh()
          },
        })
      } else {
        await createRoute(supabase, hotelId, base)
      }
      await onSaved()
    } catch (cause) {
      setError(readableTransfersError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={Boolean(route)}
      title={existing ? 'Modifica tratta' : 'Nuova tratta'}
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          {existing ? <Button variant="danger" className="push-left" onClick={() => void onDelete(existing)} disabled={saving}>Elimina</Button> : null}
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="transfer-route-form" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="transfer-route-form" onSubmit={submit}>
        <label className="form-field"><span>Nome punto</span><input name="point_label" required minLength={1} maxLength={120} defaultValue={existing?.point_label ?? ''} placeholder="Es. Aeroporto Marco Polo" /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="route-category" name="point_category" value={pointCategory} onChange={(v) => setPointCategory(v as TransferRoute['point_category'])}>
            {Object.entries(TRANSFER_POINT_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Modalità</span><input name="transfer_mode" maxLength={60} defaultValue={existing?.transfer_mode ?? ''} placeholder="Es. Auto privata, Auto + motoscafo" /></label>
        <label className="form-field"><span>Veicolo</span>
          <Select id="route-vehicle-type" name="vehicle_type" value={vehicleType} onChange={(v) => setVehicleType(v as TransferVehicleType | '')}>
            <option value="">— Non specificato —</option>
            {Object.entries(TRANSFER_VEHICLE_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Durata (minuti)</span><input name="duration_minutes" type="number" min={1} defaultValue={existing?.duration_minutes ?? ''} /></label>
        <PriceGrid tiers={tiers} onChange={setTiers} />

        <div className="form-field">
          <span>Bagagli inclusi gratis (per persona)</span>
          <small>Quantità gratuita per persona, per ciascuna tipologia -- le stesse 4 che l'ospite seleziona nel modulo transfer.</small>
        </div>
        <label className="form-field"><span>Bagaglio personale</span>
          <input type="number" min={0} value={includedBagsPersonal} onChange={(e) => setIncludedBagsPersonal(Number(e.target.value) || 0)} />
        </label>
        <label className="form-field"><span>Bagaglio a mano</span>
          <input type="number" min={0} value={includedBagsCabin} onChange={(e) => setIncludedBagsCabin(Number(e.target.value) || 0)} />
        </label>
        <label className="form-field"><span>Bagaglio da stiva</span>
          <input type="number" min={0} value={includedBagsStandard} onChange={(e) => setIncludedBagsStandard(Number(e.target.value) || 0)} />
        </label>
        <label className="form-field"><span>Bagaglio voluminoso</span>
          <input type="number" min={0} value={includedBagsLarge} onChange={(e) => setIncludedBagsLarge(Number(e.target.value) || 0)} />
        </label>
        <label className="form-field"><span>Costo per bagaglio extra (€)</span>
          <input type="number" min={0} step="0.01" value={extraBagPrice} onChange={(e) => setExtraBagPrice(e.target.value)} placeholder="Es. 10" />
        </label>

        <label className="form-field span2"><span>Termini di cancellazione (facoltativo)</span>
          <textarea rows={3} maxLength={2000} value={cancellationPolicy} onChange={(e) => setCancellationPolicy(e.target.value)} placeholder="Es. Cancellazione gratuita fino a 24 ore prima. Oltre tale termine verrà addebitato il 50% della tariffa." />
          <small>Mostrato all'ospite quando sceglie questa tratta. Se vuoto, l'ospite vede solo una dicitura generica (richiesta soggetta a conferma).</small>
        </label>

        <label className="form-field span2"><span>Compagnia taxi predefinita (facoltativa)</span>
          <Select id="route-default-taxi-company" name="default_taxi_company_id" value={defaultTaxiCompanyId} onChange={setDefaultTaxiCompanyId}>
            <option value="">— Nessuna: assegnazione manuale all'accettazione —</option>
            {activeCompanies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
          </Select>
          <small>Se impostata, ogni richiesta su questa tratta viene assegnata automaticamente a questa compagnia quando viene accettata.</small>
        </label>

        <div className="form-field span2">
          <span>Provvigione per questa tratta (facoltativa)</span>
          <small>Se non impostata, si usa l'accordo commerciale generico della compagnia taxi (Impostazioni).</small>
        </div>
        <label className="form-field"><span>Tipo</span>
          <Select id="route-commission-type" name="commission_type" value={commissionType} onChange={(v) => setCommissionType(v as TransferCommissionType | '')}>
            <option value="">— Usa il generico —</option>
            {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </label>
        {commissionType ? (
          <>
            <label className="form-field"><span>Calcolata</span>
              <Select id="route-commission-basis" name="commission_basis" value={commissionBasis} onChange={(v) => setCommissionBasis(v as TransferCommissionBasis)}>
                {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field">
              <span>Provvigione {commissionType === 'percentage' ? '(%)' : '(€)'}</span>
              <input type="number" min={0} max={commissionType === 'percentage' ? 100 : undefined} step="0.01" value={commissionRate} onChange={(e) => setCommissionRate(e.target.value)} />
            </label>
          </>
        ) : null}

        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}
