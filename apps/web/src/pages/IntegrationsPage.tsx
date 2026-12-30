import { useEffect, useState, type FormEvent } from 'react'
import { Button, PageHeader, Tabs } from '@homisuite/ui'
import { supabase } from '../core/client'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { PageState } from '../components/PageState'
import { useCoreHotel } from './HotelCorePages'
import {
  loadPmsIntegrationStatus,
  savePmsIntegrationConfig,
  triggerPmsSync,
  type PmsIntegrationStatus,
  type PmsMode,
  type PmsSyncResult,
} from '../core/pmsIntegration'

function syncStatusLabel(status: PmsIntegrationStatus['last_sync_status']): string {
  if (status === 'success') return 'Ultima sincronizzazione riuscita'
  if (status === 'error') return 'Ultima sincronizzazione non riuscita'
  return 'Nessuna sincronizzazione ancora eseguita'
}

// Platform-level "Integrazioni": the Core-native PMS settings page from
// docs/architecture/hotel-core-pms-ownership.md's "step 2" -- reads/writes
// through core_get_pms_integration_status/core_save_pms_integration
// (gated on core.property.manage, no Housekeeping entitlement needed),
// replacing the Housekeeping-coupled form that used to be the only way to
// configure a property's PMS. core.property.manage is property_admin and
// organization_admin only (confirmed against role_permissions): a
// receptionist or manager cannot open this page at all, matching the
// architecture doc's own release gate ("receptionist cannot read or
// modify credentials").
export function IntegrationsPage() {
  const runtime = useModuleRuntime()
  const propertyId = runtime.property?.id ?? null
  const { hotelId } = useCoreHotel()
  const [access, setAccess] = useState<'loading' | 'allowed' | 'denied'>('loading')

  useEffect(() => {
    if (!propertyId) return
    let cancelled = false
    void runtime.hasPermission('core.property.manage').then((allowed) => {
      if (!cancelled) setAccess(allowed ? 'allowed' : 'denied')
    })
    return () => { cancelled = true }
  }, [propertyId, runtime])

  if (!propertyId || access === 'loading') {
    return <PageState kind="loading" title="Caricamento Integrazioni…" />
  }
  if (access === 'denied') {
    return (
      <PageState
        kind="unavailable"
        title="Non hai accesso a questa sezione."
        description="Solo chi amministra la struttura o l'organizzazione può configurare le integrazioni."
      />
    )
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={runtime.property?.name}
        title="Integrazioni"
        description="Collega il gestionale (PMS) della struttura per sincronizzare camere e soggiorni automaticamente."
      />
      <PmsIntegrationCard propertyId={propertyId} hotelId={hotelId} />
    </div>
  )
}

function PmsIntegrationCard({ propertyId, hotelId }: { propertyId: string; hotelId: string | null }) {
  const [status, setStatus] = useState<PmsIntegrationStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [mode, setMode] = useState<PmsMode>('manual')
  const [ohipHotelCode, setOhipHotelCode] = useState('')
  const [ohipEnterpriseId, setOhipEnterpriseId] = useState('')
  const [ohipGatewayUrl, setOhipGatewayUrl] = useState('')
  const [ohipClientId, setOhipClientId] = useState('')
  const [ohipClientSecret, setOhipClientSecret] = useState('')
  const [ohipAppKey, setOhipAppKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState<PmsSyncResult | null>(null)

  async function reload() {
    try {
      const data = await loadPmsIntegrationStatus(supabase, propertyId)
      setStatus(data)
      setMode(data.mode)
      setOhipHotelCode(data.ohip_hotel_code ?? '')
      setOhipEnterpriseId(data.ohip_enterprise_id ?? '')
      setOhipGatewayUrl(data.ohip_gateway_url ?? '')
      setLoadError(null)
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setSaveError(null)
    setSaved(false)
    try {
      await savePmsIntegrationConfig(supabase, propertyId, {
        mode,
        ohipHotelCode,
        ohipEnterpriseId,
        ohipGatewayUrl,
        ohipClientId: ohipClientId.trim() || null,
        ohipClientSecret: ohipClientSecret.trim() || null,
        ohipAppKey: ohipAppKey.trim() || null,
      })
      setOhipClientId('')
      setOhipClientSecret('')
      setOhipAppKey('')
      setSaved(true)
      await reload()
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Salvataggio non riuscito.')
    } finally {
      setSaving(false)
    }
  }

  async function onSync() {
    if (!hotelId) return
    setSyncing(true)
    setSyncResult(null)
    try {
      const result = await triggerPmsSync(supabase, hotelId)
      setSyncResult(result)
    } catch (cause) {
      setSyncResult({ ok: false, error: cause instanceof Error ? cause.message : 'Sincronizzazione non riuscita.' })
    } finally {
      setSyncing(false)
      await reload()
    }
  }

  if (!status) {
    return <PageState kind="loading" title="Caricamento configurazione PMS…" />
  }

  return (
    <section className="shell-card" style={{ padding: 16 }}>
      {loadError ? <p className="form-error">{loadError}</p> : null}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>Gestionale (PMS)</h2>
        <Tabs
          aria-label="Modalità PMS"
          items={[
            { value: 'manual', label: 'Manuale' },
            { value: 'opera', label: 'Oracle OPERA (OHIP)' },
          ]}
          value={mode}
          onValueChange={(value) => setMode(value as PmsMode)}
        />
      </div>

      {mode === 'manual' ? (
        <p style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 0 }}>
          Camere e soggiorni vengono gestiti a mano in Homisuite. Passa a Oracle OPERA per sincronizzarli automaticamente dal gestionale.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="modal-form" style={{ marginTop: 14 }}>
          <label className="form-field"><span>Codice hotel OHIP</span>
            <input required value={ohipHotelCode} onChange={(event) => setOhipHotelCode(event.target.value)} placeholder="es. PVVCVE" />
          </label>
          <label className="form-field"><span>Enterprise ID</span>
            <input value={ohipEnterpriseId} onChange={(event) => setOhipEnterpriseId(event.target.value)} placeholder="es. VENCOL" />
          </label>
          <label className="form-field"><span>URL gateway OHIP</span>
            <input
              required
              value={ohipGatewayUrl}
              onChange={(event) => setOhipGatewayUrl(event.target.value)}
              placeholder="https://xxxxx.hospitality-api.eu-frankfurt-1.ocs.oraclecloud.com"
            />
          </label>
          <label className="form-field"><span>Client ID</span>
            <input
              required={!status.has_credentials}
              value={ohipClientId}
              onChange={(event) => setOhipClientId(event.target.value)}
              placeholder={status.has_credentials ? 'Configurato — lascia vuoto per non cambiarlo' : ''}
            />
          </label>
          <label className="form-field"><span>Client secret</span>
            <input
              type="password"
              required={!status.has_credentials}
              value={ohipClientSecret}
              onChange={(event) => setOhipClientSecret(event.target.value)}
              placeholder={status.has_credentials ? 'Configurato — lascia vuoto per non cambiarlo' : ''}
            />
          </label>
          <label className="form-field"><span>App key</span>
            <input
              type="password"
              value={ohipAppKey}
              onChange={(event) => setOhipAppKey(event.target.value)}
              placeholder={status.has_credentials ? 'Configurato — lascia vuoto per non cambiarlo' : ''}
            />
          </label>
          {saveError ? <p className="form-error">{saveError}</p> : null}
          {saved ? <p style={{ color: 'var(--green-ink)', fontSize: 13, margin: 0 }}>Configurazione salvata.</p> : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
          </div>
        </form>
      )}

      {mode === 'opera' && status.has_credentials ? (
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <span className={`hk-pill status-${status.last_sync_status ?? 'never'}`}>{syncStatusLabel(status.last_sync_status)}</span>
            {status.last_sync_at ? (
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                {new Date(status.last_sync_at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            ) : null}
          </div>
          {status.last_sync_error ? <p className="form-error" style={{ marginBottom: 10 }}>{status.last_sync_error}</p> : null}
          <Button type="button" variant="secondary" disabled={syncing || !hotelId} onClick={onSync}>
            {syncing ? 'Sincronizzazione…' : 'Sincronizza ora'}
          </Button>
          {syncResult ? (
            <p style={{ marginTop: 8, fontSize: 13, color: syncResult.ok ? 'var(--green-ink)' : 'var(--red-ink)' }}>
              {syncResult.ok
                ? `Sincronizzazione completata: ${syncResult.created ?? 0} nuovi, ${syncResult.updated ?? 0} aggiornati.`
                : `Sincronizzazione non riuscita: ${syncResult.error ?? ''}`}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
