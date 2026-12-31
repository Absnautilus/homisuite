import { Publication } from './Directory'
import { useEffect, useState, type ReactElement } from 'react'
import { Button, Checkbox, ModuleNav } from '@homisuite/ui'
import { Car, Compass, Gift, Settings, Utensils } from 'lucide-react'
import { supabase } from '../lib/supabase'

const sections = {
  dining: ['Ristoranti', 'Numero di tavoli', 'Coperti', 'Cucina', 'Turni'],
  experiences: ['Experiences', 'Durata in minuti', 'Partecipanti massimi', 'Punto di ritrovo', 'Servizi inclusi'],
  specials: ['Specials', 'Preavviso in ore', 'Ordini al giorno', 'Prodotti', 'Modalità di consegna'],
  transfer: ['Transfer', 'Numero di mezzi', 'Numero di autisti', 'Tipi di mezzo', 'Zone servite'],
}
type Module = keyof typeof sections
const moduleIcons: Record<Module, ReactElement> = {
  dining: <Utensils />,
  experiences: <Compass />,
  specials: <Gift />,
  transfer: <Car />,
}
type ProfileTab = 'general' | Module
type Draft = Record<string, string>
export function ProfilePanel({
  manager,
  id,
  name,
  modules,
}: {
  manager: boolean
  id: string
  name: string
  modules: Module[]
}) {
  const [fields, set] = useState<Draft | null>(null)
  const [error, E] = useState(false)
  const [busy, B] = useState(false)
  const [saved, S] = useState(false)
  const [tab, setTab] = useState<ProfileTab>('general')
  useEffect(() => {
    let alive = true
    void supabase
      .from('partner_profile_drafts')
      .select('fields')
      .eq('partner_id', id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return
        if (error) {
          E(true)
          return
        }
        const raw = data?.fields ?? {}
        set(Object.fromEntries(Object.entries(raw).filter((x): x is [string, string] => typeof x[1] === 'string')))
      })
    return () => {
      alive = false
    }
  }, [id])
  if (!fields) return <p role="status">{error ? 'Profilo non disponibile. Riprova più tardi.' : 'Caricamento…'}</p>
  function edit(key: string, value: string) {
    set((prev) => ({ ...prev, [key]: value }))
    S(false)
  }
  function input(key: string, label: string, type = 'text') {
    return (
      <label key={key} className="partner-field">
        {label}
        <input
          type={type}
          min={type === 'number' ? 0 : undefined}
          maxLength={200}
          value={fields?.[key] ?? ''}
          onChange={(e) => edit(key, e.target.value)}
        />
      </label>
    )
  }
  const draft: Draft = { ...Object.fromEntries(modules.map((k) => [k, 'yes'])), ...fields }
  const selectedFor = (k: Module) => (fields[k] === undefined ? modules.includes(k) : fields[k] === 'yes')
  // Every line of business is always offered as a tab (not just the ones
  // already in the catalog) -- this is where a partner self-reports a
  // service they haven't formally set up yet, so gating the tab on
  // `modules` would hide the very checkbox that turns it on.
  const tabs: { value: ProfileTab; label: string; icon: ReactElement }[] = [
    { value: 'general', label: 'Generale', icon: <Settings /> },
    ...(Object.keys(sections) as Module[]).map((k) => ({ value: k, label: sections[k][0]!, icon: moduleIcons[k] })),
  ]
  return (
    <>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          B(true)
          E(false)
          const { error } = await supabase.from('partner_profile_drafts').upsert({ partner_id: id, fields: draft })
          B(false)
          E(!!error)
          S(!error)
        }}
      >
        <fieldset className="hub-profile" disabled={busy}>
          <ModuleNav
            propertyName={name}
            moduleName="Profilo"
            ariaLabel="Sezioni Profilo"
            items={tabs}
            value={tab}
            onValueChange={(next) => setTab(next as ProfileTab)}
          />
          <p className="muted" style={{ marginTop: -10 }}>
            Bozza privata condivisa con il team. I servizi descritti qui non modificano le autorizzazioni degli hotel.
          </p>
          {tab === 'general' ? (
            <section className="partner-card">
              <h2>{name}</h2>
              {input('address', 'Indirizzo')}
              {input('phone', 'Telefono', 'tel')}
              {input('email', 'Email pubblica', 'email')}
              {input('url', 'Sito web', 'url')}
              {input('languages', 'Lingue')}
              <label className="partner-field">
                Descrizione
                <textarea
                  rows={4}
                  maxLength={1500}
                  value={fields.description ?? ''}
                  onChange={(e) => edit('description', e.target.value)}
                />
              </label>
            </section>
          ) : (
            <section className="partner-card">
              <h2>{sections[tab][0]}</h2>
              <label>
                <Checkbox
                  aria-label={`Offriamo ${sections[tab][0]}`}
                  checked={selectedFor(tab)}
                  onCheckedChange={(v) => edit(tab, v ? 'yes' : 'no')}
                />{' '}
                Offriamo questo servizio
              </label>
              {selectedFor(tab) && sections[tab].slice(1).map((label, i) => input(tab + i, label, i < 2 ? 'number' : 'text'))}
            </section>
          )}
          <Button type="submit">{busy ? 'Salvataggio…' : 'Salva bozza'}</Button>
          {error && <p role="alert">Salvataggio non riuscito. Riprova.</p>}
          {saved && <p role="status">Bozza salvata</p>}
        </fieldset>
      </form>
      {manager && <Publication name={name} id={id} fields={draft} />}
    </>
  )
}
