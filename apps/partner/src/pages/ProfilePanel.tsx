import { Publication } from './Directory'
import { useEffect, useState } from 'react'
import { Button, Checkbox, PageHeader } from '@homisuite/ui'
import { supabase } from '../lib/supabase'

const sections = {
  dining: ['Ristoranti', 'Numero di tavoli', 'Coperti', 'Cucina', 'Turni'],
  experiences: ['Experiences', 'Durata in minuti', 'Partecipanti massimi', 'Punto di ritrovo', 'Servizi inclusi'],
  specials: ['Specials', 'Preavviso in ore', 'Ordini al giorno', 'Prodotti', 'Modalità di consegna'],
  transfer: ['Transfer', 'Numero di mezzi', 'Numero di autisti', 'Tipi di mezzo', 'Zone servite'],
}
type Module = keyof typeof sections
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
  return (
    <>
      <PageHeader
        title="Profilo attività"
        description="Bozza privata condivisa con il team. I servizi descritti qui non modificano le autorizzazioni degli hotel."
      />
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
          <section className="partner-card">
            <h2>Servizi offerti</h2>
            {(Object.keys(sections) as Module[]).map((k) => {
              const [title, ...labels] = sections[k]
              const selected = fields[k] === undefined ? modules.includes(k) : fields[k] === 'yes'
              return (
                <div key={k} className="hub-group">
                  <label>
                    <Checkbox
                      aria-label={title}
                      checked={selected}
                      onCheckedChange={(v) => edit(k, v ? 'yes' : 'no')}
                    />{' '}
                    {title}
                  </label>
                  {selected && labels.map((label, i) => input(k + i, label, i < 2 ? 'number' : 'text'))}
                </div>
              )
            })}
          </section>
          <Button type="submit">{busy ? 'Salvataggio…' : 'Salva bozza'}</Button>
          {error && <p role="alert">Salvataggio non riuscito. Riprova.</p>}
          {saved && <p role="status">Bozza salvata</p>}
        </fieldset>
      </form>
      {manager && <Publication name={name} id={id} fields={draft} />}
    </>
  )
}
