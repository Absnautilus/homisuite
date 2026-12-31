import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react'
import { Button, Checkbox, DatePicker, ModuleNav, readStoredThemePreference, resolveTheme, setThemePreference, subscribeThemeChange, TimePicker, useUndo } from '@homisuite/ui'
import { Car, Compass, ExternalLink, Gift, Moon, Plus, Settings, Sun, Trash2, Utensils } from 'lucide-react'
import {
  addBlackoutDate, createDriver, createStripeConnectOnboardingLink, deleteBlackoutDate, listMyBlackoutDates,
  listMyHours, setDriverActive, setMyHours, setPaymentMode, StripeConnectOnboardingError, updateCapacity,
  updateNavVisibility,
} from '../api'
import { DAY_LABELS } from '../types'
import type {
  PartnerBlackoutDate, PartnerCapacity, PartnerDriver, PartnerHours, PartnerKind, PartnerNavVisibility,
  PartnerPaymentMode, PartnerPaymentSettings,
} from '../types'

type SettingsTab = 'general' | 'transfer' | 'dining' | 'experiences' | 'specials'

interface SettingsPanelProps {
  dining: boolean
  experiences: boolean
  specials: boolean
  isTaxiCompany: boolean
  servicePartnerId: string
  initialCapacity: PartnerCapacity
  onCapacitySaved: (capacity: PartnerCapacity) => void
  navVisibility: PartnerNavVisibility
  onNavVisibilityChanged: (visibility: PartnerNavVisibility) => void
  businessName: string | null
  email: string | null
  kind: PartnerKind | null
  drivers: PartnerDriver[] | null
  onDriversChanged: () => Promise<void>
  role: string
  paymentSettings: PartnerPaymentSettings | null
  onPaymentSettingsChanged: (settings: PartnerPaymentSettings) => void
}

export function SettingsPanel({
  dining, experiences, specials, isTaxiCompany, servicePartnerId, initialCapacity, onCapacitySaved, navVisibility,
  onNavVisibilityChanged, businessName, email, kind, drivers, onDriversChanged, role, paymentSettings,
  onPaymentSettingsChanged,
}: SettingsPanelProps) {
  // Which sections apply depends on which lines of business this account
  // actually runs -- shown via the same ModuleNav chrome every app.homisuite
  // module uses for its own primary section switcher (the gradient card +
  // icon-labelled pill row, e.g. Dining's Prenotazioni/Ristoranti/Categorie/
  // Impostazioni), not the bare accent-filled Tabs used for a one-off picker
  // like PartnerTab's Partner/Scopri/Richieste -- so a multi-service partner
  // doesn't see every section dumped into one undifferentiated grid, and
  // Impostazioni gets the same module header every other section already has.
  const tabs: { value: SettingsTab; label: string; icon: ReactElement }[] = [
    { value: 'general', label: 'Generale', icon: <Settings /> },
    ...(kind === 'taxi_company' ? [{ value: 'transfer' as const, label: 'Transfer', icon: <Car /> }] : []),
    ...(dining ? [{ value: 'dining' as const, label: 'Ristorazione', icon: <Utensils /> }] : []),
    ...(experiences ? [{ value: 'experiences' as const, label: 'Esperienze', icon: <Compass /> }] : []),
    ...(specials ? [{ value: 'specials' as const, label: 'Specials', icon: <Gift /> }] : []),
  ]
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general')
  const currentTab = tabs.some((t) => t.value === settingsTab) ? settingsTab : 'general'

  const [theme, setTheme] = useState(() => resolveTheme(readStoredThemePreference()))
  useEffect(() => subscribeThemeChange(() => setTheme(resolveTheme(readStoredThemePreference()))), [])

  const [savingNavVisibility, setSavingNavVisibility] = useState(false)
  async function toggleNavVisibility(key: keyof PartnerNavVisibility, value: boolean) {
    const next = { ...navVisibility, [key]: value }
    setSavingNavVisibility(true)
    setError(null)
    try {
      await updateNavVisibility(next)
      onNavVisibilityChanged(next)
    } catch {
      setError('Non è stato possibile aggiornare la visibilità. Riprova.')
    } finally {
      setSavingNavVisibility(false)
    }
  }

  const [seatsIndoor, setSeatsIndoor] = useState(initialCapacity.seatsIndoor?.toString() ?? '')
  const [seatsOutdoor, setSeatsOutdoor] = useState(initialCapacity.seatsOutdoor?.toString() ?? '')
  const [availabilityNotes, setAvailabilityNotes] = useState(initialCapacity.availabilityNotes ?? '')
  const [savingCapacity, setSavingCapacity] = useState(false)
  const [capacitySaved, setCapacitySaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [hours, setHours] = useState<PartnerHours[] | null>(null)
  const [savingHours, setSavingHours] = useState(false)

  const [blackoutDates, setBlackoutDates] = useState<PartnerBlackoutDate[] | null>(null)
  const [newBlackoutDate, setNewBlackoutDate] = useState('')
  const [newBlackoutNote, setNewBlackoutNote] = useState('')

  const [newDriverName, setNewDriverName] = useState('')
  const [newDriverPhone, setNewDriverPhone] = useState('')
  const [newDriverVehicle, setNewDriverVehicle] = useState('')
  const [savingDriver, setSavingDriver] = useState(false)
  const [togglingDriverId, setTogglingDriverId] = useState<string | null>(null)

  const [savingPaymentMode, setSavingPaymentMode] = useState(false)
  const [connectingStripe, setConnectingStripe] = useState(false)
  const [externalLinkDraft, setExternalLinkDraft] = useState(paymentSettings?.externalPaymentLinkUrl ?? '')
  const [paymentError, setPaymentError] = useState<string | null>(null)

  const pushUndo = useUndo()

  const loadExtras = useCallback(async () => {
    try {
      const [h, b] = await Promise.all([listMyHours(), listMyBlackoutDates()])
      setHours(h)
      setBlackoutDates(b)
    } catch {
      setError('Non è stato possibile caricare orari e date non disponibili.')
    }
  }, [])

  useEffect(() => { void loadExtras() }, [loadExtras])

  async function saveCapacity(event: FormEvent) {
    event.preventDefault()
    const previous = initialCapacity
    setSavingCapacity(true)
    setError(null)
    setCapacitySaved(false)
    try {
      const capacity: PartnerCapacity = {
        seatsIndoor: seatsIndoor.trim() ? Number(seatsIndoor) : null,
        seatsOutdoor: seatsOutdoor.trim() ? Number(seatsOutdoor) : null,
        availabilityNotes: availabilityNotes.trim() || null,
      }
      await updateCapacity(capacity)
      onCapacitySaved(capacity)
      setCapacitySaved(true)
      pushUndo({
        message: 'Capienza aggiornata.',
        undo: async () => {
          await updateCapacity(previous)
          onCapacitySaved(previous)
          setSeatsIndoor(previous.seatsIndoor?.toString() ?? '')
          setSeatsOutdoor(previous.seatsOutdoor?.toString() ?? '')
          setAvailabilityNotes(previous.availabilityNotes ?? '')
        },
      })
    } catch {
      setError('Non è stato possibile salvare. Riprova.')
    } finally {
      setSavingCapacity(false)
    }
  }

  // A day with no hours row just means "chiuso" -- toggling it on seeds a
  // sensible default range the partner then adjusts, rather than forcing
  // them to type both times just to mark a day open.
  function toggleDay(day: number) {
    setHours((current) => {
      if (!current) return current
      if (current.some((h) => h.dayOfWeek === day)) return current.filter((h) => h.dayOfWeek !== day)
      return [...current, { id: `new-${day}`, dayOfWeek: day, opensAt: '12:00', closesAt: '22:00' }].sort((a, b) => a.dayOfWeek - b.dayOfWeek)
    })
  }

  function updateDayTime(day: number, field: 'opensAt' | 'closesAt', value: string) {
    setHours((current) => current ? current.map((h) => (h.dayOfWeek === day ? { ...h, [field]: value } : h)) : current)
  }

  async function saveHours() {
    if (!hours) return
    const previous = hours
    setSavingHours(true)
    setError(null)
    try {
      await setMyHours(servicePartnerId, hours.map((h) => ({ dayOfWeek: h.dayOfWeek, opensAt: h.opensAt, closesAt: h.closesAt })))
      await loadExtras()
      pushUndo({
        message: 'Orari di apertura aggiornati.',
        undo: async () => {
          await setMyHours(servicePartnerId, previous.map((h) => ({ dayOfWeek: h.dayOfWeek, opensAt: h.opensAt, closesAt: h.closesAt })))
          await loadExtras()
        },
      })
    } catch {
      setError('Non è stato possibile salvare gli orari. Riprova.')
    } finally {
      setSavingHours(false)
    }
  }

  async function submitBlackout(event: FormEvent) {
    event.preventDefault()
    if (!newBlackoutDate) return
    setError(null)
    const date = newBlackoutDate
    const note = newBlackoutNote.trim() || null
    try {
      const id = await addBlackoutDate(servicePartnerId, date, note)
      setNewBlackoutDate('')
      setNewBlackoutNote('')
      await loadExtras()
      pushUndo({
        message: 'Data non disponibile aggiunta.',
        undo: async () => {
          await deleteBlackoutDate(id)
          await loadExtras()
        },
      })
    } catch {
      setError('Non è stato possibile aggiungere la data. Riprova.')
    }
  }

  async function removeBlackout(blackout: PartnerBlackoutDate) {
    setError(null)
    try {
      await deleteBlackoutDate(blackout.id)
      await loadExtras()
      pushUndo({
        message: 'Data non disponibile rimossa.',
        undo: async () => {
          await addBlackoutDate(servicePartnerId, blackout.blackoutDate, blackout.note)
          await loadExtras()
        },
      })
    } catch {
      setError('Non è stato possibile rimuovere la data. Riprova.')
    }
  }

  async function submitDriver(event: FormEvent) {
    event.preventDefault()
    if (!newDriverName.trim() || !newDriverPhone.trim()) return
    setSavingDriver(true)
    setError(null)
    try {
      await createDriver(servicePartnerId, newDriverName.trim(), newDriverPhone.trim(), newDriverVehicle.trim() || null)
      setNewDriverName('')
      setNewDriverPhone('')
      setNewDriverVehicle('')
      await onDriversChanged()
    } catch {
      setError('Non è stato possibile aggiungere l’autista. Riprova.')
    } finally {
      setSavingDriver(false)
    }
  }

  async function toggleDriver(driver: PartnerDriver) {
    setTogglingDriverId(driver.id)
    setError(null)
    try {
      await setDriverActive(driver.id, !driver.active)
      await onDriversChanged()
    } catch {
      setError('Non è stato possibile aggiornare l’autista. Riprova.')
    } finally {
      setTogglingDriverId(null)
    }
  }

  async function changePaymentMode(mode: PartnerPaymentMode) {
    setSavingPaymentMode(true)
    setPaymentError(null)
    try {
      await setPaymentMode(servicePartnerId, mode, mode === 'external_link' ? externalLinkDraft.trim() || null : null)
      onPaymentSettingsChanged({ ...paymentSettings!, paymentMode: mode, externalPaymentLinkUrl: mode === 'external_link' ? externalLinkDraft.trim() || null : paymentSettings!.externalPaymentLinkUrl })
    } catch {
      setPaymentError('Non è stato possibile aggiornare la modalità di incasso. Riprova.')
    } finally {
      setSavingPaymentMode(false)
    }
  }

  async function saveExternalLink(event: FormEvent) {
    event.preventDefault()
    await changePaymentMode('external_link')
  }

  async function connectStripe() {
    setConnectingStripe(true)
    setPaymentError(null)
    try {
      const url = await createStripeConnectOnboardingLink(servicePartnerId)
      window.location.href = url
    } catch (caught) {
      const code = caught instanceof StripeConnectOnboardingError ? caught.code : null
      setPaymentError(
        code === 'stripe_not_configured'
          ? 'I pagamenti online non sono ancora configurati su Homisuite: riprova più tardi.'
          : 'Non è stato possibile avviare il collegamento con Stripe. Riprova.',
      )
    } finally {
      setConnectingStripe(false)
    }
  }

  return (
    <div className="partner-panel">
      {error ? <p className="login-error" role="alert">{error}</p> : null}

      {tabs.length > 1 ? (
        <ModuleNav
          propertyName={businessName ?? 'Homisuite'}
          moduleName="Impostazioni"
          ariaLabel="Sezioni Impostazioni"
          items={tabs}
          value={currentTab}
          onValueChange={(next) => setSettingsTab(next as SettingsTab)}
        />
      ) : null}

      <div className="partner-settings-grid">
      {currentTab === 'general' && (
        <>
      <section className="partner-settings-section">
        <h2>Account</h2>
        <div className="partner-account-row">
          <span className="partner-account-row-label"><strong>Attività</strong><small>{businessName ?? '—'}</small></span>
        </div>
        <div className="partner-account-row">
          <span className="partner-account-row-label"><strong>Email</strong><small>{email ?? '—'}</small></span>
        </div>
        <div className="partner-account-row">
          <span className="partner-account-row-label"><strong>Tema</strong><small>{theme === 'dark' ? 'Scuro' : 'Chiaro'}</small></span>
          <span className="partner-theme-toggle">
            <Button variant="chip" size="sm" pressed={theme === 'light'} aria-label="Tema chiaro" onClick={() => setThemePreference('light')}><Sun size={15} /></Button>
            <Button variant="chip" size="sm" pressed={theme === 'dark'} aria-label="Tema scuro" onClick={() => setThemePreference('dark')}><Moon size={15} /></Button>
          </span>
        </div>
      </section>

      <section className="partner-settings-section">
        <h2>Visibilità sidebar</h2>
        <p className="muted" style={{ marginTop: -4, marginBottom: 4 }}>
          Nascondi dalla sidebar le categorie che non vuoi mostrare al team, senza toccare i servizi attivi.
        </p>
        {(
          [
            ...(isTaxiCompany ? [{ key: 'transfer' as const, label: 'Transfer' }] : []),
            ...(dining ? [{ key: 'dining' as const, label: 'Ristorazione' }] : []),
            ...(experiences ? [{ key: 'experiences' as const, label: 'Esperienze' }] : []),
            ...(specials ? [{ key: 'specials' as const, label: 'Specials' }] : []),
          ]
        ).map(({ key, label }) => (
          <div key={key} className="partner-account-row">
            <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Checkbox
                checked={navVisibility[key]}
                disabled={savingNavVisibility}
                onCheckedChange={(checked) => void toggleNavVisibility(key, checked)}
              />
              {label}
            </label>
          </div>
        ))}
      </section>

      {role === 'manager' && paymentSettings && (
        <section className="partner-settings-section">
          <h2>Pagamenti</h2>
          <p className="muted" style={{ marginTop: -4, marginBottom: 12 }}>
            Scegli come gli ospiti pagano online in anticipo i tuoi servizi.
          </p>
          {paymentError ? <p className="login-error" role="alert">{paymentError}</p> : null}

          <div style={{ display: 'grid', gap: 10 }}>
            <label className="partner-payment-mode-row">
              <input
                type="radio"
                name="payment-mode"
                checked={paymentSettings.paymentMode === 'cash_only'}
                disabled={savingPaymentMode}
                onChange={() => void changePaymentMode('cash_only')}
              />
              <span>
                <strong>Solo contanti/POS a bordo</strong>
                <small>Nessun pagamento online mostrato all'ospite — tutto resta come oggi.</small>
              </span>
            </label>

            <label className="partner-payment-mode-row">
              <input
                type="radio"
                name="payment-mode"
                checked={paymentSettings.paymentMode === 'stripe_connect'}
                disabled={savingPaymentMode || !paymentSettings.stripeConnectChargesEnabled}
                onChange={() => void changePaymentMode('stripe_connect')}
              />
              <span>
                <strong>Stripe Connect</strong>
                <small>La commissione viene trattenuta automaticamente al momento del pagamento: nessuna riscossione manuale.</small>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
                  <span className={`partner-stripe-badge ${paymentSettings.stripeConnectDetailsSubmitted ? 'ok' : 'wait'}`}>
                    {paymentSettings.stripeConnectDetailsSubmitted ? 'Dati inviati' : 'Dati da completare'}
                  </span>
                  <span className={`partner-stripe-badge ${paymentSettings.stripeConnectChargesEnabled ? 'ok' : 'wait'}`}>
                    {paymentSettings.stripeConnectChargesEnabled ? 'Incassi attivi' : 'Incassi non ancora attivi'}
                  </span>
                  <span className={`partner-stripe-badge ${paymentSettings.stripeConnectPayoutsEnabled ? 'ok' : 'wait'}`}>
                    {paymentSettings.stripeConnectPayoutsEnabled ? 'Bonifici attivi' : 'Bonifici non ancora attivi'}
                  </span>
                  <Button type="button" variant="secondary" size="sm" disabled={connectingStripe} onClick={() => void connectStripe()}>
                    <ExternalLink size={14} />
                    {paymentSettings.stripeConnectAccountId ? (connectingStripe ? 'Apertura…' : 'Gestisci su Stripe') : (connectingStripe ? 'Apertura…' : 'Connetti con Stripe')}
                  </Button>
                </div>
              </span>
            </label>

            <label className="partner-payment-mode-row">
              <input
                type="radio"
                name="payment-mode"
                checked={paymentSettings.paymentMode === 'external_link'}
                disabled={savingPaymentMode}
                onChange={() => void changePaymentMode('external_link')}
              />
              <span>
                <strong>Link esterno</strong>
                <small>Un link che gestite voi (un vostro account Stripe, SumUp, PayPal, bonifico…). Homisuite mostra solo il link; la commissione resta da conciliare nel Rendiconto.</small>
              </span>
            </label>

            {paymentSettings.paymentMode === 'external_link' && (
              <form onSubmit={(event) => void saveExternalLink(event)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginLeft: 26 }}>
                <label className="partner-field" style={{ flex: 1, minWidth: 220 }}>
                  <span>Link di pagamento predefinito</span>
                  <input
                    type="url"
                    value={externalLinkDraft}
                    onChange={(event) => setExternalLinkDraft(event.target.value)}
                    placeholder="https://…"
                  />
                </label>
                <Button type="submit" disabled={savingPaymentMode}>{savingPaymentMode ? 'Salvataggio…' : 'Salva link'}</Button>
              </form>
            )}
          </div>
        </section>
      )}

      <section className="partner-settings-section">
        <h2>Orari di apertura</h2>
        {hours === null ? (
          <p className="muted">Caricamento…</p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {DAY_LABELS.map((label, day) => {
              const entry = hours.find((h) => h.dayOfWeek === day)
              return (
                <div key={day} className="partner-hours-row">
                  <label className="partner-hours-toggle" htmlFor={`day-${day}`}>
                    <Checkbox id={`day-${day}`} checked={Boolean(entry)} onCheckedChange={() => toggleDay(day)} aria-label={label} />
                    <span>{label}</span>
                  </label>
                  {entry ? (
                    <div className="partner-hours-times">
                      <TimePicker ariaLabel={`Apertura ${label}`} value={entry.opensAt.slice(0, 5)} onChange={(value) => updateDayTime(day, 'opensAt', value)} />
                      <span>–</span>
                      <TimePicker ariaLabel={`Chiusura ${label}`} value={entry.closesAt.slice(0, 5)} onChange={(value) => updateDayTime(day, 'closesAt', value)} />
                    </div>
                  ) : <span className="muted" style={{ fontSize: 13 }}>Chiuso</span>}
                </div>
              )
            })}
            <div>
              <Button onClick={() => void saveHours()} disabled={savingHours}>{savingHours ? 'Salvataggio…' : 'Salva orari'}</Button>
            </div>
          </div>
        )}
      </section>

      <section className="partner-settings-section">
        <h2>Date non disponibili</h2>
        <form onSubmit={(event) => void submitBlackout(event)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="partner-field">
            <span>Data</span>
            <DatePicker ariaLabel="Data non disponibile" value={newBlackoutDate} onChange={setNewBlackoutDate} />
          </label>
          <label className="partner-field" style={{ flex: 1, minWidth: 160 }}>
            <span>Nota (facoltativa)</span>
            <input value={newBlackoutNote} onChange={(event) => setNewBlackoutNote(event.target.value)} placeholder="Es. chiuso per ferie" />
          </label>
          <Button type="submit"><Plus size={14} /> Aggiungi</Button>
        </form>
        {blackoutDates === null ? null : blackoutDates.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>Nessuna data segnata come non disponibile.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0', display: 'grid', gap: 6 }}>
            {blackoutDates.map((blackout) => (
              <li key={blackout.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span>{new Date(`${blackout.blackoutDate}T00:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}{blackout.note ? ` — ${blackout.note}` : ''}</span>
                <Button variant="ghost" size="sm" aria-label="Rimuovi" onClick={() => void removeBlackout(blackout)}><Trash2 size={16} /></Button>
              </li>
            ))}
          </ul>
        )}
      </section>
        </>
      )}

      {currentTab === 'transfer' && (
        <section className="partner-settings-section">
          <h2>Autisti</h2>
          <form onSubmit={(event) => void submitDriver(event)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label className="partner-field">
              <span>Nome</span>
              <input value={newDriverName} onChange={(event) => setNewDriverName(event.target.value)} required />
            </label>
            <label className="partner-field">
              <span>Telefono</span>
              <input value={newDriverPhone} onChange={(event) => setNewDriverPhone(event.target.value)} required />
            </label>
            <label className="partner-field" style={{ flex: 1, minWidth: 160 }}>
              <span>Veicolo (facoltativo)</span>
              <input value={newDriverVehicle} onChange={(event) => setNewDriverVehicle(event.target.value)} placeholder="Es. Fiat 500X bianca" />
            </label>
            <Button type="submit" disabled={savingDriver}>{savingDriver ? 'Salvataggio…' : <><Plus size={14} /> Aggiungi</>}</Button>
          </form>
          {drivers === null || drivers.length === 0 ? (
            <p className="muted" style={{ marginTop: 10 }}>Nessun autista aggiunto.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0', display: 'grid', gap: 6 }}>
              {drivers.map((driver) => (
                <li key={driver.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className={driver.active ? undefined : 'muted'}>
                    {driver.name} · {driver.phone}{driver.vehicleInfo ? ` · ${driver.vehicleInfo}` : ''}{!driver.active ? ' (disattivato)' : ''}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={togglingDriverId === driver.id}
                    onClick={() => void toggleDriver(driver)}
                  >
                    {driver.active ? 'Disattiva' : 'Riattiva'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {currentTab === 'dining' && (
        <section className="partner-settings-section">
          <h2>Capienza</h2>
          <form onSubmit={(event) => void saveCapacity(event)} style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label className="partner-field">
                <span>Posti dentro</span>
                <input type="number" min={0} value={seatsIndoor} onChange={(event) => setSeatsIndoor(event.target.value)} />
              </label>
              <label className="partner-field">
                <span>Posti fuori</span>
                <input type="number" min={0} value={seatsOutdoor} onChange={(event) => setSeatsOutdoor(event.target.value)} />
              </label>
            </div>
            <label className="partner-field">
              <span>Note di disponibilità</span>
              <textarea rows={2} placeholder="Es. chiuso il lunedì, tutto prenotato sabato sera…" value={availabilityNotes} onChange={(event) => setAvailabilityNotes(event.target.value)} />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Button type="submit" disabled={savingCapacity}>{savingCapacity ? 'Salvataggio…' : 'Salva'}</Button>
              {capacitySaved ? <span className="muted" style={{ fontSize: 13 }}>Salvato.</span> : null}
            </div>
          </form>
        </section>
      )}

      {currentTab === 'experiences' && (
        <section className="partner-settings-section">
          <h2>Esperienze</h2>
          <p className="muted">Nessuna impostazione specifica per le esperienze al momento — usa la scheda Generale per orari e date non disponibili.</p>
        </section>
      )}

      {currentTab === 'specials' && (
        <section className="partner-settings-section">
          <h2>Specials</h2>
          <p className="muted">Nessuna impostazione specifica per gli specials al momento — usa la scheda Generale per orari e date non disponibili.</p>
        </section>
      )}
      </div>
    </div>
  )
}
