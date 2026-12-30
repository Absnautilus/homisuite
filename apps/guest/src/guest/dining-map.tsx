import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { DiningHour, DiningRestaurant } from '@/lib/types'
import { isOpenNow } from '@/lib/isOpenNow'
import { useLocale } from '@/lib/i18n/locale-context'

function markerIcon(open: boolean): L.DivIcon {
  const color = open ? 'var(--ok-ink, #1e7a46)' : 'var(--muted, #61658c)'
  return L.divIcon({
    className: 'dining-map-marker',
    html: `<span style="display:block;width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    popupAnchor: [0, -10],
  })
}

export function DiningMap({ restaurants, hoursByRestaurant, timezone, onSelect }: {
  restaurants: DiningRestaurant[]
  hoursByRestaurant: Map<string, DiningHour[]>
  timezone: string
  onSelect: (restaurant: DiningRestaurant) => void
}) {
  const { t } = useLocale()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const located = restaurants.filter((r): r is DiningRestaurant & { latitude: number; longitude: number } => r.latitude != null && r.longitude != null)

  useEffect(() => {
    if (!containerRef.current) return
    const map = L.map(containerRef.current, { scrollWheelZoom: true })
    mapRef.current = map
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map)
    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const markers: L.Marker[] = []
    for (const restaurant of located) {
      const open = isOpenNow(hoursByRestaurant.get(restaurant.id) ?? [], timezone)
      const marker = L.marker([restaurant.latitude, restaurant.longitude], { icon: markerIcon(open) })
        .addTo(map)
        .bindPopup(`<strong>${escapeHtml(restaurant.name)}</strong><br>${open ? t('dining.openNow') : t('dining.closedNow')}`)
      marker.on('click', () => onSelect(restaurant))
      markers.push(marker)
    }
    if (located.length > 0) {
      const bounds = L.latLngBounds(located.map((r): [number, number] => [r.latitude, r.longitude]))
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 })
    } else {
      map.setView([41.9028, 12.4964], 5)
    }
    return () => {
      markers.forEach((marker) => marker.remove())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located, timezone])

  return (
    <div>
      <div ref={containerRef} className="h-[70vh] w-full overflow-hidden rounded-lg" />
      {restaurants.length > 0 && located.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">{t('dining.noLocations')}</p>
      ) : null}
    </div>
  )
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
