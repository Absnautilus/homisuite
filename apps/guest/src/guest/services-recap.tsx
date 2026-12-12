import { useEffect, useState, type ReactNode } from 'react'
import { Card, CardBody } from '@/components/ui/card'
import { StatusBadge } from '@/components/ui/badge'
import { AutoText } from '@/components/auto-text'
import {
  fetchDiningCatalog,
  fetchExperiencesCatalog,
  fetchMenu,
  fetchSpecialsCatalog,
  listMyDiningReservations,
  listMyExperienceReservations,
  listMyRequests,
  listMySpecialOrders,
} from '@/lib/guest-api'
import { useLocale } from '@/lib/i18n/locale-context'
import type {
  DiningReservation,
  DiningReservationStatus,
  ExperienceReservation,
  ExperienceReservationStatus,
  GuestRequest,
  SpecialOrder,
} from '@/lib/types'

// Max items shown -- this is a glance-at-the-homepage recap, not a second
// copy of each module's own "mine" list (which still has the full list,
// cancel buttons, feedback, etc.). Anyone with more than this many active
// items at once opens the module itself for the rest.
const MAX_ITEMS = 5

// Same color-bucket reuse Dining/Experiences' own "mine" screens already
// do (see their own STATUS_BUCKET comments) -- not reinventing a badge
// vocabulary, just picking which of the 4 existing buckets each status
// belongs to.
const DINING_BUCKET: Record<DiningReservationStatus, 'requested' | 'in_progress' | 'completed' | 'cancelled'> = {
  new: 'requested',
  pending: 'requested',
  scheduled: 'requested',
  in_progress: 'in_progress',
  unavailable: 'in_progress',
  confirmed: 'completed',
  cancelled: 'cancelled',
  declined: 'cancelled',
}
const EXPERIENCE_BUCKET: Record<ExperienceReservationStatus, 'requested' | 'completed' | 'cancelled'> = {
  pending: 'requested',
  confirmed: 'completed',
  declined: 'cancelled',
  cancelled: 'cancelled',
}

interface RecapItem {
  id: string
  moduleSlug: string
  title: ReactNode
  subtitle: string
  badgeLabel: string
  badgeBucket: 'requested' | 'in_progress' | 'completed' | 'cancelled'
  createdAt: string
}

function formatDate(iso: string, locale: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(locale, { day: '2-digit', month: 'short' })
}

export function ServicesRecap({
  token,
  availableModuleSlugs,
  onOpen,
}: {
  token: string
  availableModuleSlugs: string[]
  onOpen: (moduleSlug: string) => void
}) {
  const { t, locale } = useLocale()
  const [items, setItems] = useState<RecapItem[] | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      const collected: RecapItem[] = []

      if (availableModuleSlugs.includes('guest_requests')) {
        try {
          const [requests, { types }] = await Promise.all([listMyRequests(token), fetchMenu()])
          const typeInfo = new Map(types.map((rt) => [rt.id, { name: rt.name, name_i18n: rt.name_i18n }]))
          for (const r of requests as GuestRequest[]) {
            if (r.status !== 'requested' && r.status !== 'in_progress') continue
            const info = typeInfo.get(r.request_type_id)
            collected.push({
              id: `guest_requests:${r.id}`,
              moduleSlug: 'guest_requests',
              title: info ? <AutoText text={info.name} translations={info.name_i18n} /> : t('directory.housekeeping'),
              subtitle: t('directory.housekeeping'),
              badgeLabel: t(`statusLabel.${r.status}`),
              badgeBucket: r.status,
              createdAt: r.created_at,
            })
          }
        } catch {
          // this module's section of the recap just doesn't appear
        }
      }

      if (availableModuleSlugs.includes('dining')) {
        try {
          const [reservations, { restaurants }] = await Promise.all([listMyDiningReservations(token), fetchDiningCatalog()])
          for (const r of reservations as DiningReservation[]) {
            const bucket = DINING_BUCKET[r.confirmation_status]
            if (bucket === 'cancelled') continue
            collected.push({
              id: `dining:${r.id}`,
              moduleSlug: 'dining',
              title: restaurants.find((rest) => rest.id === r.restaurant_id)?.name ?? t('directory.dining'),
              subtitle: `${formatDate(r.reservation_date, locale)} · ${r.reservation_time.slice(0, 5)}`,
              badgeLabel: t(`dining.myStatus.${bucket}`),
              badgeBucket: bucket,
              createdAt: r.created_at,
            })
          }
        } catch {
          // this module's section of the recap just doesn't appear
        }
      }

      if (availableModuleSlugs.includes('experiences')) {
        try {
          const [reservations, { experiences }] = await Promise.all([listMyExperienceReservations(token), fetchExperiencesCatalog()])
          for (const r of reservations as ExperienceReservation[]) {
            const bucket = EXPERIENCE_BUCKET[r.confirmation_status]
            if (bucket === 'cancelled') continue
            collected.push({
              id: `experiences:${r.id}`,
              moduleSlug: 'experiences',
              title: experiences.find((e) => e.id === r.experience_id)?.name ?? t('directory.experiences'),
              subtitle: `${formatDate(r.reservation_date, locale)} · ${r.reservation_time.slice(0, 5)}`,
              badgeLabel: t(`experiences.myStatus.${bucket}`),
              badgeBucket: bucket,
              createdAt: r.created_at,
            })
          }
        } catch {
          // this module's section of the recap just doesn't appear
        }
      }

      if (availableModuleSlugs.includes('specials')) {
        try {
          const [orders, { specials }] = await Promise.all([listMySpecialOrders(token), fetchSpecialsCatalog()])
          for (const o of orders as SpecialOrder[]) {
            if (o.status !== 'requested' && o.status !== 'in_progress') continue
            const name = specials.find((s) => s.id === o.special_id)?.name ?? t('directory.specials')
            collected.push({
              id: `specials:${o.id}`,
              moduleSlug: 'specials',
              title: o.quantity ? `${o.quantity} × ${name}` : name,
              subtitle: t('directory.specials'),
              badgeLabel: t(`specials.myStatus.${o.status}`),
              badgeBucket: o.status,
              createdAt: o.created_at,
            })
          }
        } catch {
          // this module's section of the recap just doesn't appear
        }
      }

      if (cancelled) return
      collected.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      setItems(collected)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [token, availableModuleSlugs, locale, t])

  if (!items || items.length === 0) return null

  return (
    <Card>
      <CardBody className="space-y-2.5">
        <p className="text-xs font-bold tracking-wide text-muted uppercase">{t('directory.recapTitle')}</p>
        <div className="space-y-2">
          {items.slice(0, MAX_ITEMS).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpen(item.moduleSlug)}
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-line bg-white px-3 py-2 text-left hover:border-accent-soft-line hover:bg-accent-soft"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                <span className="block truncate text-xs text-muted">{item.subtitle}</span>
              </span>
              <span className="shrink-0">
                <StatusBadge status={item.badgeBucket} label={item.badgeLabel} />
              </span>
            </button>
          ))}
        </div>
      </CardBody>
    </Card>
  )
}
