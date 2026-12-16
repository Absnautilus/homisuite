import { useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import type { HomeTodoGroup, HomeTodoItem } from '../homeAggregation'

interface TodoListProps {
  groups: HomeTodoGroup[]
  // Per-group action state (which item is currently being processed,
  // its error if any) -- keyed by group key, lives in the parent since the
  // parent is what actually calls the mutation and owns the group list.
  pendingKey: string | null
  errorByGroup: Record<string, string>
  onAction: (group: HomeTodoGroup, item: HomeTodoItem) => void
  // Transfer's "Assegna" has no single-click action (it needs to know
  // WHICH company) -- the parent renders its own inline picker for that one
  // actionKind via this slot instead of the generic button.
  renderCustomAction?: (group: HomeTodoGroup, item: HomeTodoItem) => React.ReactNode
}

export function TodoList({ groups, pendingKey, errorByGroup, onAction, renderCustomAction }: TodoListProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  function toggle(key: string) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (groups.length === 0) {
    return <p className="home-todo-empty">Tutto fatto. Nessuna task rimasta per oggi.</p>
  }

  return (
    <div className="home-todo-list">
      {groups.map((group) => {
        const isOpen = expanded.has(group.key)
        const primaryItem = group.items[0]
        const pending = pendingKey === `${group.key}:${primaryItem?.id}`
        const groupError = errorByGroup[group.key]
        return (
          <div className={`home-todo-item${group.urgent ? ' urgent' : ''}`} key={group.key}>
            <div className="home-todo-row" onClick={(event) => {
              if ((event.target as HTMLElement).closest('.home-quick-btn, .home-open-link, .home-select')) return
              toggle(group.key)
            }}>
              <span className="n">{group.items.length}</span>
              <div className="home-todo-body">
                <p>{group.label}</p>
                {groupError ? <p className="home-todo-error">{groupError}</p> : null}
              </div>
              {(() => {
                if (!primaryItem) return null
                const custom = group.actionKind && renderCustomAction ? renderCustomAction(group, primaryItem) : null
                if (custom) return custom
                if (!group.actionKind || !group.actionLabel) return null
                return (
                  <button
                    className="home-quick-btn"
                    type="button"
                    disabled={pending}
                    onClick={() => onAction(group, primaryItem)}
                  >
                    {pending ? 'Un attimo…' : group.actionLabel}
                  </button>
                )
              })()}
              {primaryItem ? (
                <a className="home-open-link" href={primaryItem.openHref} target="_blank" rel="noopener" title="Apri nel modulo" aria-label="Apri nel modulo">
                  <ExternalLink size={13} />
                </a>
              ) : null}
              <button className="home-expand-toggle" type="button" aria-label="Mostra dettagli" onClick={() => toggle(group.key)}>
                <ChevronDown size={14} style={{ transform: isOpen ? 'rotate(180deg)' : undefined }} />
              </button>
            </div>
            {isOpen ? (
              <div className="home-todo-detail">
                {group.items.length === 1 ? (
                  <dl className="home-todo-detail-grid">
                    {group.items[0]!.detail.map((field) => (
                      <div className="home-todo-detail-field" key={field.label}>
                        <dt>{field.label}</dt>
                        <dd>{field.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <ul className="home-todo-mini-list">
                    {group.items.map((item) => {
                      const itemPending = pendingKey === `${group.key}:${item.id}`
                      const custom = group.actionKind && renderCustomAction ? renderCustomAction(group, item) : null
                      return (
                        <li key={item.id}>
                          <span>{item.summary}</span>
                          <span className="home-todo-mini-actions">
                            {custom ?? (group.actionKind && group.actionLabel ? (
                              <button
                                className="home-quick-btn is-small"
                                type="button"
                                disabled={itemPending}
                                onClick={() => onAction(group, item)}
                              >
                                {itemPending ? '…' : group.actionLabel}
                              </button>
                            ) : null)}
                            <a className="home-open-link" href={item.openHref} target="_blank" rel="noopener" title="Apri nel modulo" aria-label="Apri nel modulo">
                              <ExternalLink size={12} />
                            </a>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
