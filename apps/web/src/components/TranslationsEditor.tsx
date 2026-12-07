import { useState } from 'react'
import { Languages } from 'lucide-react'
import { CATALOG_LOCALES } from '../lib/i18n/catalogLocales'

interface TranslationsEditorProps {
  label: string
  value: Record<string, string>
  onChange: (next: Record<string, string>) => void
  multiline?: boolean
}

// A plain controlled map editor for a *_i18n jsonb column (one text field
// per supported locale, Italian excluded -- see catalogLocales' own
// comment on why). Collapsed by default: most categories/items only ever
// get a handful of languages filled in, so showing all 11 fields up front
// would dwarf the rest of the form. Blank fields are dropped from the map
// on every change rather than stored as '' -- an empty string and "no
// translation for this locale" must stay the same thing for AutoText's
// own fallback-to-base-language check (`translations?.[locale] || text`)
// to work, since '' is falsy but still a key the lookup would otherwise
// find before falling back.
export function TranslationsEditor({ label, value, onChange, multiline }: TranslationsEditorProps) {
  const [open, setOpen] = useState(false)
  const filled = Object.keys(value).filter((code) => value[code]?.trim()).length

  function setLocale(code: string, text: string) {
    const next = { ...value }
    if (text.trim()) next[code] = text
    else delete next[code]
    onChange(next)
  }

  return (
    <div className="form-field span2">
      <button type="button" className="translations-toggle" onClick={() => setOpen((o) => !o)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Languages size={14} />
        {label} {filled > 0 ? `(${filled})` : ''}
        <span aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>
      {open ? (
        <div className="translations-grid">
          {CATALOG_LOCALES.map(({ code, label: localeLabel }) => (
            <label key={code} className="form-field">
              <span>{localeLabel}</span>
              {multiline ? (
                <textarea rows={2} value={value[code] ?? ''} onChange={(e) => setLocale(code, e.target.value)} />
              ) : (
                <input value={value[code] ?? ''} onChange={(e) => setLocale(code, e.target.value)} maxLength={200} />
              )}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  )
}
