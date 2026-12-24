import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ExternalLink, Search } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { HOME_MODULE_LABEL, type HomeModuleSlug, type HomeServiceItem } from '../homeAggregation'

const TYPE_PILLS: { value: HomeModuleSlug | 'tutti'; label: string }[] = [
  { value: 'tutti', label: 'Tutti' },
  { value: 'guest_requests', label: 'Room Request' },
  { value: 'dining', label: 'Ristorazione' },
  { value: 'experiences', label: 'Esperienze' },
  { value: 'specials', label: 'Specials' },
  { value: 'transfers', label: 'Transfer' },
]

export function ServicesTable({ items }: { items: HomeServiceItem[] }) {
  const [typeFilter, setTypeFilter] = useState<HomeModuleSlug | 'tutti'>('tutti')
  const [statusFilter, setStatusFilter] = useState<'tutti' | 'red' | 'amber' | 'green'>('tutti')
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (typeFilter !== 'tutti' && item.module !== typeFilter) return false
      if (statusFilter !== 'tutti' && item.statusTone !== statusFilter) return false
      if (q) {
        const haystack = [item.room ?? '', item.guest ?? '', item.title].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [items, typeFilter, statusFilter, search])

  return (
    <FullscreenableCard label="Servizi di oggi" className="home-svc-card">
      <div className="home-svc-head">
        <h2>Servizi di oggi</h2>
        <span className="count">{visible.length} servizi</span>
      </div>
      <div className="home-svc-filters">
        <div className="home-svc-search">
          <Search size={14} />
          <input type="text" placeholder="Cerca camera o ospite…" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <div className="home-svc-pills">
          {TYPE_PILLS.map((pill) => (
            <button
              key={pill.value}
              type="button"
              className={`home-svc-pill${typeFilter === pill.value ? ' active' : ''}`}
              onClick={() => setTypeFilter(pill.value)}
            >
              {pill.label}
            </button>
          ))}
        </div>
        <Select id="home-svc-status" name="home-svc-status" value={statusFilter} onChange={(v) => setStatusFilter(v as typeof statusFilter)}>
          <option value="tutti">Tutti gli stati</option>
          <option value="red">Urgente</option>
          <option value="amber">Da confermare / in attesa</option>
          <option value="green">Confermato</option>
        </Select>
      </div>
      <div className="home-svc-table-wrap">
        <table className="home-svc-table">
          <thead>
            <tr><th></th><th>Ora</th><th>Camera</th><th>Servizio</th><th>Dettaglio</th><th>Stato</th><th></th></tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const isOpen = expandedId === item.id
              return (
                <Fragment key={item.id}>
                  <tr
                    className={`home-svc-row${isOpen ? ' expanded' : ''}`}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('.home-open-link')) return
                      setExpandedId(isOpen ? null : item.id)
                    }}
                  >
                    <td><ChevronDown size={14} className="home-svc-chevron" style={{ transform: isOpen ? 'rotate(180deg)' : undefined }} /></td>
                    <td>{item.time ?? '—'}</td>
                    <td className="room-cell">{item.room ?? '—'}</td>
                    <td><span className="badge accent">{HOME_MODULE_LABEL[item.module]}</span></td>
                    <td>{item.title}</td>
                    <td><span className={`badge ${item.statusTone}`}>{item.statusLabel}</span></td>
                    <td>
                      <a className="home-open-link" href={item.openHref} target="_blank" rel="noopener" title="Apri nel modulo" aria-label="Apri nel modulo">
                        <ExternalLink size={13} />
                      </a>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="home-svc-detail-row">
                      <td colSpan={7}>
                        <dl className="home-svc-detail-grid">
                          {item.guest ? <div className="home-svc-detail-field"><dt>Ospite</dt><dd>{item.guest}</dd></div> : null}
                          {item.detail.map((field) => (
                            <div className="home-svc-detail-field" key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>
                          ))}
                        </dl>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {visible.length === 0 ? <p className="home-svc-empty">Nessun servizio corrisponde ai filtri selezionati.</p> : null}
      </div>
    </FullscreenableCard>
  )
}
