import { Checkbox } from './checkbox'
import { Button } from './button'
import './experience.css'

export type Tier = { min: number; max: number; mode: 'person' | 'group'; price: number }
export type Variant = { id: string; name: string; minutes: number; capacity: number; tiers: Tier[] }
export type ExperienceOptions = { variants: Variant[]; cancellation_terms: Record<string, string>; price: number | null }
export type AcceptedQuote = {
  variant: Omit<Variant, 'tiers'> | null
  tier: Tier | null
  currency: string
  terms: Record<string, string>
  unit: number | null
  total: number | null
}

export function experienceQuote(item: ExperienceOptions, id: string, count: number): AcceptedQuote | null {
  const choice = item.variants.find(v => v.id === id)
  const tier = choice?.tiers.find(t => count >= t.min && count <= t.max) ?? null
  if ((id && !choice) || count < 1 || !Number.isInteger(count) || (item.variants.length && !tier)) return null
  const unit = tier?.price ?? item.price
  return {
    variant: choice ? { id: choice.id, name: choice.name, minutes: choice.minutes, capacity: choice.capacity } : null,
    tier, unit, terms: item.cancellation_terms, currency: 'EUR',
    total: unit == null ? null : Math.round(unit * 100) * (tier?.mode === 'group' ? 1 : count) / 100,
  }
}

function hasDuration(option: Pick<Variant, 'name' | 'minutes'>) {
  return new RegExp(`(?:^|[^0-9])${option.minutes}\\s*min(?:uti|utes?)?\\b`, 'i').test(option.name)
}

export function QuoteSummary({ quote, locale = 'it', duration, labels = {
  duration: 'Durata', total: 'Prezzo totale', policy: 'Politiche di cancellazione',
} }: {
  quote?: AcceptedQuote | null
  locale?: string
  duration?: number | null
  labels?: { duration: string; total: string; policy: string }
}) {
  if (!quote) return null
  const terms = [quote.terms[locale], quote.terms.it, quote.terms.en, ...Object.values(quote.terms)].find(text => text?.trim())
  const minutes = quote.variant?.minutes ?? duration
  const name = quote.variant?.name.trim()
  const showName = name && !new RegExp(`^${minutes}\\s*min(?:uti|utes?)?$`, 'i').test(name)
  if (!name && !minutes && quote.total == null && !terms) return null
  return <div className="ui-quote">
    {showName && <strong>{name}</strong>}
    {(!!minutes || quote.total != null) && <dl aria-live="polite">
      {!!minutes && <div><dt>{labels.duration}</dt><dd>{new Intl.NumberFormat(locale, {
        style: 'unit', unit: 'minute', unitDisplay: 'short',
      }).format(minutes)}</dd></div>}
      {quote.total != null && <div><dt>{labels.total}</dt><dd>{new Intl.NumberFormat(locale, {
        style: 'currency', currency: quote.currency,
      }).format(quote.total)}</dd></div>}
    </dl>}
    {terms && <div><h3>{labels.policy}</h3><p className="ui-experience-terms">{terms}</p></div>}
  </div>
}

export function VariantEditor({ value, onChange, terms, onTerms }: {
  value: Variant[]; onChange: (v: Variant[]) => void; terms: string; onTerms: (s: string) => void
}) {
  const initial: Tier = { min: 1, max: 1, mode: 'person', price: 0 }
  return <div className="ui-experience-editor">
    <strong>Opzioni e prezzi</strong>
    {value.map((v, i) => {
      const edit = (patch: Partial<Variant>) => onChange(value.map(x => x === v ? { ...v, ...patch } : x))
      return <fieldset key={v.id}>
        <legend>Opzione {i + 1}</legend>
        <label>Nome opzione<input required value={v.name} onChange={e => edit({ name: e.target.value })} /></label>
        <label>Minuti<input required type="number" min={1} value={v.minutes || ''} onChange={e => edit({ minutes: +e.target.value })} /></label>
        <label>Capacità<input required type="number" min={1} value={v.capacity || ''} onChange={e => edit({ capacity: +e.target.value })} /></label>
        {v.tiers.map((t, j) => {
          const change = (patch: Partial<Tier>) => edit({ tiers: v.tiers.map((x,k) => k === j ? { ...x, ...patch } : x) })
          return <fieldset key={j}>
            <legend>Fascia {j + 1}</legend>
            <label>Da<input type="number" required min={(v.tiers[j-1]?.max ?? 0)+1} value={t.min || ''} onChange={e => change({ min: +e.target.value })} /></label>
            <label>A<input type="number" required min={t.min} max={v.capacity} value={t.max || ''} onChange={e => change({ max: +e.target.value })} /></label>
            <label>Prezzo (€)<input type="number" required min={0} step="0.01" value={t.price} onChange={e => change({ price: +e.target.value })} /></label>
            <label><Checkbox checked={t.mode === 'group'} onCheckedChange={checked => change({ mode: checked ? 'group' : 'person' })} /> Per gruppo (altrimenti per persona)</label>
            <Button type="button" variant="secondary" disabled={v.tiers.length === 1} onClick={() => edit({ tiers: v.tiers.filter((_,k) => j !== k) })}>Rimuovi fascia</Button>
          </fieldset>
        })}
        <Button type="button" variant="secondary" onClick={() => edit({ tiers: [...v.tiers, { ...initial, min: (v.tiers.at(-1)?.max ?? 0)+1, max: v.capacity }] })}>Aggiungi fascia</Button>
        <Button type="button" variant="secondary" onClick={() => onChange(value.filter(x => x !== v))}>Rimuovi opzione</Button>
      </fieldset>
    })}
    <Button type="button" variant="secondary" onClick={() => onChange([...value, { id: crypto.randomUUID(), name: '', minutes: 60, capacity: 1, tiers: [initial] }])}>Aggiungi opzione</Button>
    <label>Condizioni di cancellazione (IT)<textarea value={terms} onChange={e => onTerms(e.target.value)} /></label>
  </div>
}

export function ExperienceChoices({ options, onSelect, locale = 'it', labels, selected }: {
  options: Variant[]
  onSelect: (id: string) => void
  locale?: string
  labels: { heading: string; person: string; group: string; participants: string }
  selected?: string
}) {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 })
  return <section className="ui-experience-choices" aria-label={labels.heading}>
    <strong>{labels.heading}</strong>
    {options.map(option => <button key={option.id} type="button" className="ui-experience-choice"
      aria-pressed={selected === undefined ? undefined : selected === option.id}
      onClick={() => onSelect(option.id)}>
      <span className="ui-experience-heading"><strong>{option.name}</strong>{!hasDuration(option) && <span>{option.minutes} min</span>}</span>
      {option.tiers.map(tier => <span className="ui-experience-rate" key={tier.min}>
        <span>{labels.participants} {tier.min === tier.max ? tier.min : tier.min + '–' + tier.max}</span>
        <span><b>{format.format(tier.price)}</b> {tier.mode === 'group' ? labels.group : labels.person}</span>
      </span>)}
    </button>)}
  </section>
}
