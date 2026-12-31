import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { PartnerDriver } from '../types'

export type DriverMapStatus = 'busy' | 'free' | 'off'

// Same divIcon-dot approach as apps/web's RestaurantsMap.tsx -- Leaflet's
// default pin images ship as separate files the bundler doesn't resolve
// without extra config, and a colored dot already reads the driver's
// status at a glance.
function markerIcon(color: string): L.DivIcon {
  return L.divIcon({
    className: 'partner-driver-map-marker',
    html: `<span style="display:block;width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    popupAnchor: [0, -10],
  })
}

function minutesAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (minutes < 1) return 'adesso'
  if (minutes === 1) return '1 minuto fa'
  if (minutes < 60) return `${minutes} minuti fa`
  const hours = Math.round(minutes / 60)
  return hours === 1 ? '1 ora fa' : `${hours} ore fa`
}

interface DriversMapProps {
  drivers: PartnerDriver[]
  statusOf: (driver: PartnerDriver) => DriverMapStatus
}

const STATUS_COLOR: Record<DriverMapStatus, string> = {
  free: '#1e7a46',
  busy: '#a16207',
  off: '#9294b8',
}

export function DriversMap({ drivers, statusOf }: DriversMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)

  const located = drivers.filter(
    (d): d is PartnerDriver & { lastLat: number; lastLng: number } => d.lastLat != null && d.lastLng != null,
  )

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
    for (const driver of located) {
      const status = statusOf(driver)
      const marker = L.marker([driver.lastLat, driver.lastLng], { icon: markerIcon(STATUS_COLOR[status]) })
        .addTo(map)
        .bindPopup(
          `<strong>${escapeHtml(driver.name)}</strong>` +
            (driver.vehicleInfo ? `<br>${escapeHtml(driver.vehicleInfo)}` : '') +
            (driver.lastLocationAt ? `<br>Aggiornato ${escapeHtml(minutesAgo(driver.lastLocationAt))}` : ''),
        )
      markers.push(marker)
    }
    if (located.length > 0) {
      const bounds = L.latLngBounds(located.map((d): [number, number] => [d.lastLat, d.lastLng]))
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 })
    }
    return () => {
      markers.forEach((marker) => marker.remove())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located])

  if (located.length === 0) {
    return (
      <p className="partner-card-notes">
        Nessun autista sta condividendo la posizione al momento (serve una corsa assegnata/in corso e il permesso di
        geolocalizzazione sul suo telefono).
      </p>
    )
  }

  return <div ref={containerRef} className="partner-driver-map" />
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
