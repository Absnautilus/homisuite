import { ArrowRight, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { HomeTodoGroup } from '../homeAggregation'

export interface ModuleGridEntry {
  slug: string
  title: string
  description: string
  path: string
  icon: LucideIcon
}

interface ModuleBadge {
  tone: 'red' | 'amber' | 'slate'
  label: string
}

// Badges come straight from the same groups "Da fare oggi" already shows --
// no separate query, just a different presentation of the same counts, per
// module.
function badgesForModule(slug: string, groups: HomeTodoGroup[]): ModuleBadge[] {
  const moduleKey = slug === 'guest_requests' ? 'guest_requests'
    : slug === 'transfers' ? 'transfers'
    : slug === 'dining' ? 'dining'
    : slug === 'experiences' ? 'experiences'
    : slug === 'specials' ? 'specials'
    : slug === 'smart_inbox' ? 'smart_inbox'
    : slug === 'shifts' ? 'shifts'
    : null
  if (!moduleKey) return []
  const mine = groups.filter((group) => group.module === moduleKey)
  const urgentCount = mine.filter((group) => group.urgent).reduce((sum, group) => sum + group.items.length, 0)
  const normalCount = mine.filter((group) => !group.urgent).reduce((sum, group) => sum + group.items.length, 0)
  const badges: ModuleBadge[] = []
  if (urgentCount > 0) badges.push({ tone: 'red', label: `${urgentCount} urgente${urgentCount === 1 ? '' : 'i'}` })
  if (normalCount > 0) badges.push({ tone: 'amber', label: `${normalCount} da fare` })
  return badges
}

export function ModuleGrid({ modules, todoGroups, navPath }: { modules: ModuleGridEntry[]; todoGroups: HomeTodoGroup[]; navPath: (path: string) => string }) {
  return (
    <div className="home-modgrid">
      {modules.map((module) => {
        const badges = badgesForModule(module.slug, todoGroups)
        return (
          <Link className="home-modgrid-card" to={navPath(module.path)} key={module.slug}>
            <div className="home-modgrid-top">
              <div className="home-modgrid-icon"><module.icon size={16} /></div>
              {badges[0] ? <span className={`badge ${badges[0].tone}`}>{badges[0].label}</span> : null}
            </div>
            <h4>{module.title}</h4>
            {badges[1] ? <div className="home-modgrid-badges"><span className={`badge ${badges[1].tone}`}>{badges[1].label}</span></div> : null}
            <div className="home-modgrid-foot">
              <span>Apri modulo</span>
              <ArrowRight size={13} />
            </div>
          </Link>
        )
      })}
    </div>
  )
}
