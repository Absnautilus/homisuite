import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Restaurant, RestaurantHour } from './types'
import { isOpenNow } from './isOpenNow'

// Colored dot markers via a plain L.divIcon (inline SVG) instead of
// Leaflet's default pin images -- those ship as separate files the bundler
// doesn't resolve without extra config, and a dot lets open/closed read as
// a color at a glance instead of needing to open each popup.
function markerIcon(open: boolean): L.DivIcon {
  const color = open ? 'var(--green-ink, #1a7a4c)' : 'var(--muted, #8a8a8a)'
  return L.divIcon({
    className: 'dining-map-marker',
    html: `<span style="display:block;width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    popupAnchor: [0, -10],
  })
}

interface RestaurantsMapProps {
  restaurants: Restaurant[]
  hoursByRestaurant: Map<string, RestaurantHour[]>
  timezone: string
  onSelect: (restaurant: Restaurant) => void
}

export function RestaurantsMap({ restaurants, hoursByRestaurant, timezone, onSelect }: RestaurantsMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)

  const located = restaurants.filter((r): r is Restaurant & { latitude: number; longitude: number } => r.latitude != null && r.longitude != null)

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
        .bindPopup(`<strong>${escapeHtml(restaurant.name)}</strong><br>${open ? 'Aperto ora' : 'Chiuso ora'}`)
      marker.on('click', () => onSelect(restaurant))
      markers.push(marker)
    }
    if (located.length > 0) {
      const bounds = L.latLngBounds(located.map((r): [number, number] => [r.latitude, r.longitude]))
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 })
    } else {
      map.setView([41.9028, 12.4964], 5) // Italia, in assenza di ristoranti geolocalizzati
    }
    return () => {
      markers.forEach((marker) => marker.remove())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located, timezone])

  return (
    <div>
      <div ref={containerRef} className="dining-rest-map" />
      {restaurants.length > 0 && located.length === 0 ? (
        <p className="muted dining-empty-hint">
          Nessun ristorante ha ancora una posizione salvata. Importa o aggiorna da Google Maps nella scheda di un ristorante per aggiungerla.
        </p>
      ) : null}
    </div>
  )
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
