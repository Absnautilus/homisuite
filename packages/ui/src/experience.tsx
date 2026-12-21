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

export function QuoteSummary({ quote, locale = 'it' }: { quote?: AcceptedQuote | null; locale?: string }) {
  if (!quote) return null
  const terms = quote.terms[locale] || quote.terms.it || quote.terms.en || Object.values(quote.terms)[0]
  return <div aria-live="polite">
    {quote.variant && <p>{quote.variant.name} · {quote.variant.minutes} min</p>}
    {quote.total != null && <strong>{new Intl.NumberFormat(locale, { style: 'currency', currency: quote.currency }).format(quote.total)}</strong>}
    {terms && <p className="ui-experience-terms">{terms}</p>}
  </div>
}

export function VariantEditor({ value, onChange, terms, onTerms }: {
  value: Variant[]; onChange: (v: Variant[]) => void; terms: string; onTerms: (s: string) => void
}) {
  const initial: Tier = { min: 1, max: 1, mode: 'person', price: 0 }
  return <div className="ui-experience-editor">
    <label>Condizioni di cancellazione (IT)<textarea value={terms} onChange={e => onTerms(e.target.value)} /></label>
    {value.map((v, i) => {
      const edit = (patch: Partial<Variant>) => onChange(value.map(x => x === v ? { ...v, ...patch } : x))
      return <fieldset key={v.id}>
        <legend>Variante {i + 1}</legend>
        <label>Nome<input required value={v.name} onChange={e => edit({ name: e.target.value })} /></label>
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
        <Button type="button" variant="secondary" onClick={() => onChange(value.filter(x => x !== v))}>Rimuovi variante</Button>
      </fieldset>
    })}
    <Button type="button" variant="secondary" onClick={() => onChange([...value, { id: crypto.randomUUID(), name: '', minutes: 60, capacity: 1, tiers: [initial] }])}>Aggiungi variante</Button>
  </div>
}
