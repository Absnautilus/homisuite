import { useEffect, useRef, useState } from 'react'
import { ChevronRight, LogOut, Menu, X, type LucideIcon } from 'lucide-react'

const groups = [
  ['Operatività', ['hub', 'inbox', 'prenotazioni', 'calendario']],
  ['Servizi', ['transfer', 'fleet', 'experiences', 'specials']],
  ['Amministrazione', ['agreements', 'statement', 'team']],
  ['Vetrina', ['profile', 'impostazioni']],
] as const

const compact = '(max-width: 899px)'

export function PartnerMenu({
  items,
  current,
  name,
  role,
  select,
  logout,
}: {
  items: { value: string; label: string; icon: LucideIcon; count?: number }[]
  current: string
  name: string
  role: string
  select: (value: string) => void
  logout: () => void
}) {
  const drawer = useRef<HTMLDialogElement>(null)
  const [mobile, setMobile] = useState(() => matchMedia(compact).matches)
  useEffect(() => {
    const query = matchMedia(compact)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const menu = (
    <div className="ph-menu">
      <div className="ph-logo">
        <img src="/icon-192.png" width="35" height="35" alt="" />
        <strong>
          Homisuite<small>Partner Hub</small>
        </strong>
        {mobile && (
          <button aria-label="Chiudi menu" onClick={() => drawer.current?.close()}>
            <X size={20} />
          </button>
        )}
      </div>
      <div className="ph-company">
        <span>
          {name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((word) => word[0])
            .join('')
            .toUpperCase()}
        </span>
        <strong>
          {name}
          <small>{role}</small>
        </strong>
      </div>
      <nav aria-label="Sezioni area partner">
        {groups.map(([group, keys]) => {
          const links = keys.map((key) => items.find((i) => i.value === key)).filter((i) => i !== undefined)
          return (
            links.length > 0 && (
              <section key={group}>
                <h2>{group}</h2>
                {links.map(({ value, label, icon: Icon, count }) => (
                  <button
                    key={value}
                    aria-current={current === value ? 'page' : undefined}
                    onClick={() => {
                      drawer.current?.close()
                      select(value)
                      window.scrollTo(0, 0)
                    }}
                  >
                    <Icon size={17} aria-hidden />
                    {label}
                    {!!count && <b>({count})</b>}
                  </button>
                ))}
              </section>
            )
          )
        })}
      </nav>
      <button className="ph-logout" onClick={logout}>
        <LogOut size={17} />
        Esci
      </button>
    </div>
  )
  return (
    <>
      {mobile ? (
        <dialog
          className="ph-drawer"
          aria-label="Menu partner"
          ref={drawer}
          onClick={(e) => {
            if (e.target === e.currentTarget) drawer.current?.close()
          }}
        >
          {menu}
        </dialog>
      ) : (
        <aside className="ph-sidebar">{menu}</aside>
      )}
      <header className="ph-header">
        {mobile && (
          <button aria-label="Apri menu" aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}>
            <Menu size={22} />
          </button>
        )}
        Partner Hub <ChevronRight size={15} />
        <strong>{items.find((i) => i.value === current)?.label}</strong>
      </header>
    </>
  )
}
