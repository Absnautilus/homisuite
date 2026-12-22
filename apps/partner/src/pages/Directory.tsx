import { useState, useEffect } from 'react'
import { PageHeader, Button, Modal } from '@homisuite/ui'
import { supabase } from '../lib/supabase'
type Card = { name: string; details: Record<string, string> }
const titles = { dining: 'Ristoranti', experiences: 'Experiences', specials: 'Specials', transfer: 'Transfer' }
function Listing({ name, details: d }: Card) {
  return (
    <article className="partner-card">
      <h2>{name}</h2>
      <strong>
        {Object.entries(titles)
          .filter(([k]) => d[k] === 'yes')
          .map(([, v]) => v)
          .join(' · ')}
      </strong>
      {[d.description, d.address, d.phone, d.email, d.url, d.languages].map((x, i) =>
        x ? <span key={i}>{x}</span> : null,
      )}
    </article>
  )
}
export function Directory() {
  const [items, set] = useState<Card[] | null>(null)
  const [error, E] = useState(false),
    [q, Q] = useState(''),
    [module, M] = useState('')
  useEffect(() => {
    let alive = true
    void supabase
      .from('partner_directory')
      .select('name,details')
      .order('name')
      .then(({ data, error }) => {
        if (alive) {
          set(data ?? [])
          E(!!error)
        }
      })
    return () => {
      alive = false
    }
  }, [])
  const list = items?.filter(
    (x) =>
      (!module || x.details[module] === 'yes') &&
      [x.name, x.details.address, x.details.description].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <main className="partner-main">
      <PageHeader eyebrow="Homisuite" title="Catalogo partner" />
      <div className="hub-filters">
        <input
          aria-label="Cerca partner"
          type="search"
          placeholder="Nome, luogo o attività"
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
        <select value={module} aria-label="Tipologia" onChange={(e) => M(e.target.value)}>
          <option value="">Tutti i servizi</option>
          {Object.entries(titles).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {error ? (
        <p role="alert">Catalogo non disponibile.</p>
      ) : !list ? (
        <p>Caricamento…</p>
      ) : list.length ? (
        <div className="hub-profile">
          {list.map((x, i) => (
            <Listing key={i} {...x} />
          ))}
        </div>
      ) : (
        <p>Nessun partner trovato.</p>
      )}
    </main>
  )
}
export function Publication({ name, id, fields }: { name: string; id: string; fields: Record<string, string> }) {
  const [preview, P] = useState(false),
    [busy, B] = useState(false),
    [msg, M] = useState('')
  const [published, set] = useState<boolean | null>(null)
  useEffect(() => {
    void supabase
      .from('partner_directory')
      .select('partner_id')
      .eq('partner_id', id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error) set(!!data)
      })
  }, [id])
  async function submit(show: boolean) {
    B(true)
    const { error } = await supabase.rpc('partner_publish', { p_partner: id, p_expected: show ? fields : null })
    B(false)
    P(false)
    if (!error) set(show)
    M(
      error
        ? 'Operazione non riuscita. Seleziona un servizio, salva la bozza e riprova.'
        : show
          ? 'Scheda pubblicata.'
          : 'Scheda ritirata.',
    )
  }
  return (
    <section className="partner-card">
      <h2>Catalogo pubblico</h2>
      <p>Salva la bozza prima di pubblicare. Solo i dati mostrati nell’anteprima saranno accessibili senza login.</p>
      <div className="hub-agreement">
        <a href="/catalogo" target="_blank" rel="noreferrer">
          Apri catalogo
        </a>
        <Button variant="secondary" disabled={busy} onClick={() => P(true)}>
          Anteprima pubblica
        </Button>
        {published && (
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() => {
              if (confirm('Ritirare la scheda pubblica?')) void submit(false)
            }}
          >
            Ritira
          </Button>
        )}
      </div>
      {msg && <p role="status">{msg}</p>}
      {preview && (
        <Modal
          open
          title="Anteprima pubblica"
          onClose={() => P(false)}
          footer={
            <Button disabled={busy} onClick={() => void submit(true)}>
              Pubblica nel catalogo
            </Button>
          }
        >
          <Listing name={name} details={fields} />
        </Modal>
      )}
    </section>
  )
}
