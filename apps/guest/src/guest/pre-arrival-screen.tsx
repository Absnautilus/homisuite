import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { ArrowLeft, Boxes, Car, CheckCircle2, Compass, Gift, Minus, Plus, Ship, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { Checkbox, DatePicker, TimePicker } from '@homisuite/ui'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { FieldError, FieldGroup, Input, Label, Select, Textarea } from '@/components/ui/field'
import {
  computeTransferQuote,
  createDiningReservationRequestPrestay,
  createExperienceReservationRequestPrestay,
  createSpecialOrderRequestPrestay,
  createTransferRequestPrestay,
  fetchAvailableModules,
  fetchDiningCatalog,
  fetchExperiencesCatalog,
  fetchSpecialsCatalog,
  fetchTransferRoutes,
  type AvailableModule,
  type PrestayContact,
} from '@/lib/guest-api'
import { getHotelName } from '@/lib/env'
import { DIAL_CODES, joinPhone } from '@/lib/dialCodes'
import { CountryFlag } from '@/components/CountryFlag'
import { useLocale } from '@/lib/i18n/locale-context'
import type { TranslationKey } from '@/lib/i18n/dictionaries'
import type { DiningRestaurant, Experience, Special, TransferRoute } from '@/lib/types'

// The four modules a guest can reach before arriving -- a mirror of
// guest-app.tsx's own MODULE_LABELS/MODULE_ICONS/ModuleDirectory, but
// deliberately its own, smaller copy: guest_requests (Room Request) has no
// pre-arrival meaning at all (nobody can ask for towels in a room they
// aren't in yet), so it's never in this list, and this directory's cards
// are reachable before any login exists -- a different enough context from
// the in-stay one (no token, no stay/room context) that sharing state
// would only couple two things that happen to look similar today.
type PreArrivalSlug = 'transfers' | 'dining' | 'experiences' | 'specials'
const PRE_ARRIVAL_SLUGS: readonly PreArrivalSlug[] = ['transfers', 'dining', 'experiences', 'specials']

const PRE_ARRIVAL_LABELS: Record<PreArrivalSlug, TranslationKey> = {
  transfers: 'directory.transfers',
  dining: 'directory.dining',
  experiences: 'directory.experiences',
  specials: 'directory.specials',
}
const PRE_ARRIVAL_ICONS: Record<PreArrivalSlug, LucideIcon> = {
  transfers: Car,
  dining: UtensilsCrossed,
  experiences: Compass,
  specials: Gift,
}

type View =
  | { name: 'directory' }
  | { name: PreArrivalSlug }
  | { name: 'confirmation'; module: PreArrivalSlug; id: string }

export function PreArrivalScreen() {
  const { t } = useLocale()
  const [modules, setModules] = useState<AvailableModule[] | null>(null)
  const [view, setView] = useState<View>({ name: 'directory' })

  useEffect(() => {
    let live = true
    fetchAvailableModules()
      .then((list) => { if (live) setModules(list) })
      .catch(() => { if (live) setModules([]) })
    return () => { live = false }
  }, [])

  function onSubmitted(module: PreArrivalSlug, id: string) {
    setView({ name: 'confirmation', module, id })
  }
  function onBack() {
    setView({ name: 'directory' })
  }

  if (view.name === 'confirmation') {
    return <PreArrivalConfirmation module={view.module} id={view.id} onDone={onBack} />
  }
  if (view.name === 'transfers') {
    return <PreArrivalTransferForm onBack={onBack} onSubmitted={(id) => onSubmitted('transfers', id)} />
  }
  if (view.name === 'dining') {
    return <PreArrivalDiningForm onBack={onBack} onSubmitted={(id) => onSubmitted('dining', id)} />
  }
  if (view.name === 'experiences') {
    return <PreArrivalExperienceForm onBack={onBack} onSubmitted={(id) => onSubmitted('experiences', id)} />
  }
  if (view.name === 'specials') {
    return <PreArrivalSpecialForm onBack={onBack} onSubmitted={(id) => onSubmitted('specials', id)} />
  }

  const items = (modules ?? []).filter((m): m is AvailableModule & { slug: PreArrivalSlug } =>
    (PRE_ARRIVAL_SLUGS as readonly string[]).includes(m.slug),
  )

  return (
    <div className="space-y-3">
      <p className="text-center text-xs text-muted">{t('prearrival.subtitle')}</p>
      {modules === null ? (
        <div className="flex justify-center py-4">
          <div className="h-6 w-6 animate-spin rounded-full border-3 border-line-strong border-t-accent" />
        </div>
      ) : items.length === 0 ? (
        <p className="py-2 text-center text-sm text-muted">{t('prearrival.empty')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {items.map((m) => {
            const Icon = PRE_ARRIVAL_ICONS[m.slug] ?? Boxes
            return (
              <button
                key={m.slug}
                type="button"
                onClick={() => setView({ name: m.slug })}
                className="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-line bg-white p-4 text-center shadow-sm transition-colors hover:border-accent-soft-line hover:bg-accent-soft"
              >
                <Icon className="h-6 w-6 text-accent" />
                <span className="text-sm font-medium text-foreground">{t(PRE_ARRIVAL_LABELS[m.slug])}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function FormHeading({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useLocale()
  return (
    <CardHeader className="flex items-center gap-2">
      <button type="button" onClick={onBack} className="cursor-pointer text-muted hover:text-foreground" aria-label={t('flow.back')}>
        <ArrowLeft size={18} />
      </button>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
    </CardHeader>
  )
}

interface ContactState {
  name: string; setName: Dispatch<SetStateAction<string>>
  email: string; setEmail: Dispatch<SetStateAction<string>>
  phone: string; setPhone: Dispatch<SetStateAction<string>>
  room: string; setRoom: Dispatch<SetStateAction<string>>
  bookingRef: string; setBookingRef: Dispatch<SetStateAction<string>>
}
function useContactState(): ContactState {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [room, setRoom] = useState('')
  const [bookingRef, setBookingRef] = useState('')
  return { name, setName, email, setEmail, phone, setPhone, room, setRoom, bookingRef, setBookingRef }
}
function contactInput(c: ContactState): PrestayContact {
  return {
    guestName: c.name.trim(),
    guestEmail: c.email.trim(),
    guestPhone: c.phone.trim(),
    roomNumber: c.room.trim() || null,
    bookingReference: c.bookingRef.trim() || null,
  }
}

// Shared across all four forms: a pre-arrival guest has no stay/room for
// staff to reach them through (unlike every in-stay request), so name,
// email and phone are required here the same way create_transfer_request
// already requires them -- room/booking reference stay optional, since a
// guest ordering before arrival often doesn't have either yet.
function ContactFields({ contact }: { contact: ContactState }) {
  const { t } = useLocale()
  return (
    <>
      <FieldGroup>
        <Label htmlFor="pa-name" required>{t('prearrival.name')}</Label>
        <Input id="pa-name" required value={contact.name} onChange={(e) => contact.setName(e.target.value)} />
      </FieldGroup>
      <FieldGroup>
        <Label htmlFor="pa-email" required>{t('prearrival.email')}</Label>
        <Input id="pa-email" type="email" required value={contact.email} onChange={(e) => contact.setEmail(e.target.value)} />
      </FieldGroup>
      <FieldGroup>
        <Label htmlFor="pa-phone" required>{t('prearrival.phone')}</Label>
        <Input id="pa-phone" type="tel" required value={contact.phone} onChange={(e) => contact.setPhone(e.target.value)} />
      </FieldGroup>
      <FieldGroup>
        <Label htmlFor="pa-room">{t('prearrival.roomOptional')}</Label>
        <Input id="pa-room" value={contact.room} onChange={(e) => contact.setRoom(e.target.value)} />
      </FieldGroup>
      <FieldGroup>
        <Label htmlFor="pa-booking">{t('prearrival.bookingOptional')}</Label>
        <Input id="pa-booking" value={contact.bookingRef} onChange={(e) => contact.setBookingRef(e.target.value)} />
      </FieldGroup>
    </>
  )
}

// Exported for guest-app.tsx's own post-login "Trasferimenti" tile -- an
// in-house guest (e.g. booking their departure transfer) uses the exact
// same no-stay request form and confirmation screen as a not-yet-arrived
// one, since create_transfer_request itself has no stay/token concept at
// all (see this file's own PrestayTransferInput/createTransferRequestPrestay
// comment) -- there is no separate "in-stay" version of this to build.
// Cheapest tier across day and night -- the "da €X" figure shown on each
// route option, before the guest has picked a pax count or time (both of
// which refine the actual quote, fetched live via computeTransferQuote
// once a real route is selected).
function cheapestTierPrice(route: TransferRoute): number {
  return Math.min(...Object.values(route.price_tiers.day ?? {}), ...Object.values(route.price_tiers.night ?? {}))
}

// car/boat/car_and_boat, settable by the hotel per route (transfer_routes)
// and, independently, by the partner per fleet vehicle (partner_vehicles in
// apps/partner) -- this only renders the hotel's own route-level choice.
function VehicleTypeIcon({ type }: { type: 'car' | 'boat' | 'car_and_boat' }) {
  if (type === 'boat') return <Ship size={13} aria-hidden="true" className="shrink-0" />
  if (type === 'car_and_boat') return (
    <span className="inline-flex shrink-0 gap-0.5">
      <Car size={13} aria-hidden="true" />
      <Ship size={13} aria-hidden="true" />
    </span>
  )
  return <Car size={13} aria-hidden="true" className="shrink-0" />
}

const BAG_FIELDS = [
  { key: 'bagsPersonal', label: 'prearrival.bagsPersonal' },
  { key: 'bagsCabin', label: 'prearrival.bagsCabin' },
  { key: 'bagsStandard', label: 'prearrival.bagsStandard' },
  { key: 'bagsLarge', label: 'prearrival.bagsLarge' },
] as const satisfies readonly { key: string; label: TranslationKey }[]

// +/- stepper, not a bare number input -- airline-style baggage counts are
// always small (0-6ish), a stepper reads faster on a touch screen than
// focusing a field and typing a digit for every one of the four types.
function BagStepper({ label, value, onChange }: { label: string; value: number; onChange: (next: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-sm border-[1.5px] border-line-strong px-3 py-2">
      <span className="text-xs font-medium text-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`${label} -1`}
          disabled={value <= 0}
          onClick={() => onChange(Math.max(0, value - 1))}
          className="flex h-7 w-7 items-center justify-center rounded-full border border-line-strong text-muted hover:bg-surface-2 disabled:opacity-30"
        >
          <Minus size={13} />
        </button>
        <span className="w-4 text-center text-sm font-semibold tabular-nums">{value}</span>
        <button
          type="button"
          aria-label={`${label} +1`}
          onClick={() => onChange(value + 1)}
          className="flex h-7 w-7 items-center justify-center rounded-full border border-line-strong text-muted hover:bg-surface-2"
        >
          <Plus size={13} />
        </button>
      </div>
    </div>
  )
}

export function PreArrivalTransferForm({ onBack, onSubmitted }: { onBack: () => void; onSubmitted: (id: string) => void }) {
  const { t, locale } = useLocale()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phoneDial, setPhoneDial] = useState('+39')
  const [phoneRest, setPhoneRest] = useState('')
  const [room, setRoom] = useState('')
  const [bookingRef, setBookingRef] = useState('')
  const [direction, setDirection] = useState<'arrival' | 'departure'>('arrival')
  const [routes, setRoutes] = useState<TransferRoute[] | null>(null)
  // '' = nothing chosen yet, 'other' = free-text Da/A, else a real route id.
  const [routeChoice, setRouteChoice] = useState('')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [pax, setPax] = useState(1)
  const [bags, setBags] = useState({ bagsPersonal: 0, bagsCabin: 0, bagsStandard: 0, bagsLarge: 0 })
  const [flightNumber, setFlightNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [price, setPrice] = useState<number | null>(null)
  const [policyAccepted, setPolicyAccepted] = useState(false)

  useEffect(() => {
    let live = true
    fetchTransferRoutes()
      .then((list) => { if (live) setRoutes(list) })
      .catch(() => { if (live) setRoutes([]) })
    return () => { live = false }
  }, [])

  const selectedRoute = routes?.find((r) => r.id === routeChoice) ?? null
  const hotelName = getHotelName()

  // Per-type free allowance, shown only for the types the hotel actually
  // set one for -- most routes won't configure all four, and a flat "0
  // included" line per type would just be noise for the ones they left at
  // their default (see compute_transfer_quote's own per-type math, which
  // this mirrors for display only).
  const includedBagItems = selectedRoute
    ? ([
        [selectedRoute.included_bags_personal, t('prearrival.bagsPersonal')],
        [selectedRoute.included_bags_cabin, t('prearrival.bagsCabin')],
        [selectedRoute.included_bags_standard, t('prearrival.bagsStandard')],
        [selectedRoute.included_bags_large, t('prearrival.bagsLarge')],
      ] as const)
        .filter(([count]) => count > 0)
        .map(([count, type]) => t('prearrival.transferIncludedBagsItem', { count, type }))
    : []

  // Live price preview: re-quoted from the server (never duplicated
  // client-side) whenever anything the price depends on changes. Each bag
  // type's own count goes through separately -- its own per-person
  // allowance isn't fungible with the others (see compute_transfer_quote's
  // own header).
  useEffect(() => {
    if (!selectedRoute || !time) {
      setPrice(null)
      return
    }
    let live = true
    computeTransferQuote(selectedRoute.id, pax, bags.bagsPersonal, bags.bagsCabin, bags.bagsStandard, bags.bagsLarge, time)
      .then((value) => { if (live) setPrice(value) })
      .catch(() => { if (live) setPrice(null) })
    return () => { live = false }
  }, [selectedRoute, pax, bags.bagsPersonal, bags.bagsCabin, bags.bagsStandard, bags.bagsLarge, time])

  const routeFrom = routeChoice === 'other' ? customFrom.trim() : direction === 'arrival' ? (selectedRoute?.point_label ?? '') : (hotelName ?? '')
  const routeTo = routeChoice === 'other' ? customTo.trim() : direction === 'arrival' ? (hotelName ?? '') : (selectedRoute?.point_label ?? '')

  async function onSubmit() {
    setPending(true)
    setError(null)
    try {
      const id = await createTransferRequestPrestay({
        guestFirstName: name.trim().split(' ')[0] ?? name.trim(),
        guestLastName: name.trim().split(' ').slice(1).join(' ') || name.trim(),
        guestEmail: email.trim(),
        guestPhone: joinPhone(phoneDial, phoneRest) ?? '',
        roomNumber: room.trim() || null,
        bookingNumber: bookingRef.trim() || null,
        pax,
        bagsPersonal: bags.bagsPersonal,
        bagsCabin: bags.bagsCabin,
        bagsStandard: bags.bagsStandard,
        bagsLarge: bags.bagsLarge,
        transferDate: date,
        transferTime: time,
        direction,
        routeId: routeChoice === 'other' ? null : routeChoice || null,
        routeFrom,
        routeTo,
        arrivalMode: null,
        flightOrTrainNumber: flightNumber.trim() || null,
        notes: notes.trim() || null,
        locale,
      })
      onSubmitted(id)
    } catch {
      setError(t('prearrival.sendError'))
    } finally {
      setPending(false)
    }
  }

  const canSubmit =
    !pending && policyAccepted && routeFrom && routeTo && date && time && name.trim() && email.trim() && phoneRest.trim() && (routeChoice !== 'other' || (customFrom.trim() && customTo.trim())) &&
    (direction === 'arrival' ? Boolean(bookingRef.trim()) : Boolean(room.trim() || bookingRef.trim()))

  return (
    <Card>
      <FormHeading title={t('directory.transfers')} onBack={onBack} />
      <CardBody>
        <div className="grid grid-cols-2 gap-3">
          <FieldGroup>
            <Label htmlFor="pa-transfer-direction">{t('prearrival.transferDirection')}</Label>
            <Select id="pa-transfer-direction" value={direction} onChange={(e) => setDirection(e.target.value as 'arrival' | 'departure')}>
              <option value="arrival">{t('prearrival.transferArrival')}</option>
              <option value="departure">{t('prearrival.transferDeparture')}</option>
            </Select>
          </FieldGroup>
          <FieldGroup>
            <Label htmlFor="pa-transfer-route" required>{t('prearrival.transferRoute')}</Label>
            <Select id="pa-transfer-route" required value={routeChoice} onChange={(e) => setRouteChoice(e.target.value)} disabled={!routes}>
              <option value="" disabled>{' '}</option>
              {(routes ?? []).map((route) => (
                <option key={route.id} value={route.id}>
                  <span className="flex items-center gap-1.5">
                    {route.vehicle_type ? <VehicleTypeIcon type={route.vehicle_type} /> : null}
                    {t('prearrival.transferRouteFromPrice', { label: route.point_label, price: cheapestTierPrice(route) })}
                  </span>
                </option>
              ))}
              <option value="other">{t('prearrival.transferRouteOther')}</option>
            </Select>
          </FieldGroup>
        </div>

        {routeChoice === 'other' ? (
          <div className="grid grid-cols-2 gap-3">
            <FieldGroup>
              <Label htmlFor="pa-transfer-from" required>{t('prearrival.transferFrom')}</Label>
              <Input id="pa-transfer-from" required value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
            </FieldGroup>
            <FieldGroup>
              <Label htmlFor="pa-transfer-to" required>{t('prearrival.transferTo')}</Label>
              <Input id="pa-transfer-to" required value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </FieldGroup>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <FieldGroup>
            <Label htmlFor="pa-transfer-date" required>{t('prearrival.date')}</Label>
            <DatePicker id="pa-transfer-date" value={date} onChange={setDate} ariaLabel={t('prearrival.date')} />
          </FieldGroup>
          <FieldGroup>
            <Label htmlFor="pa-transfer-time" required>{t('prearrival.time')}</Label>
            <TimePicker id="pa-transfer-time" value={time} onChange={setTime} ariaLabel={t('prearrival.time')} />
          </FieldGroup>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <FieldGroup>
            <Label htmlFor="pa-transfer-pax" required>{t('prearrival.pax')}</Label>
            <Input id="pa-transfer-pax" type="number" min={1} required value={pax} onChange={(e) => setPax(Math.max(1, Number(e.target.value) || 1))} />
          </FieldGroup>
          <FieldGroup>
            <Label htmlFor="pa-transfer-flight">{t('prearrival.flightNumberOptional')}</Label>
            <Input id="pa-transfer-flight" value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} />
          </FieldGroup>
        </div>

        <FieldGroup>
          <Label>{t('prearrival.bags')}</Label>
          <div className="grid grid-cols-2 gap-2">
            {BAG_FIELDS.map(({ key, label }) => (
              <BagStepper key={key} label={t(label)} value={bags[key]} onChange={(next) => setBags((prev) => ({ ...prev, [key]: next }))} />
            ))}
          </div>
        </FieldGroup>

        {selectedRoute ? (
          <div className="mb-4 rounded-sm bg-surface-2 px-3 py-2.5 text-xs text-muted">
            <p className="text-sm font-semibold text-foreground">
              {t('prearrival.transferEstimatedPrice')}: {price != null ? `€${price.toFixed(2)}` : '—'}
            </p>
            {selectedRoute.vehicle_type ? (
              <p className="flex items-center gap-1.5">
                <VehicleTypeIcon type={selectedRoute.vehicle_type} />
                {t(`prearrival.vehicle${selectedRoute.vehicle_type === 'car' ? 'Car' : selectedRoute.vehicle_type === 'boat' ? 'Boat' : 'CarAndBoat'}` as TranslationKey)}
              </p>
            ) : null}
            <p>{t('prearrival.transferPriceNote')}</p>
            <p>{includedBagItems.length > 0
              ? t('prearrival.transferIncludedBags', { list: includedBagItems.join(', ') })
              : t('prearrival.transferIncludedBagsNone')}</p>
            {selectedRoute.extra_bag_price != null ? (
              <p>{t('prearrival.transferExtraBagPrice', { price: selectedRoute.extra_bag_price.toFixed(2) })}</p>
            ) : null}
            <p className="mt-1.5 border-t border-line pt-1.5 font-medium text-foreground">{t('prearrival.transferCancellationPolicy')}</p>
            <p>{selectedRoute.cancellation_policy?.trim() || t('prearrival.transferCancellationPolicyGeneric')}</p>
          </div>
        ) : routeChoice === 'other' ? (
          <div className="mb-4 rounded-sm bg-surface-2 px-3 py-2.5 text-xs text-muted">
            <p>{t('prearrival.transferPriceUnavailable')}</p>
            <p className="mt-1.5 border-t border-line pt-1.5 font-medium text-foreground">{t('prearrival.transferCancellationPolicy')}</p>
            <p>{t('prearrival.transferCancellationPolicyGeneric')}</p>
          </div>
        ) : null}

        <FieldGroup>
          <Label htmlFor="pa-name" required>{t('prearrival.name')}</Label>
          <Input id="pa-name" required value={name} onChange={(e) => setName(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-email" required>{t('prearrival.email')}</Label>
          <Input id="pa-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-phone" required>{t('prearrival.phone')}</Label>
          <div className="grid grid-cols-[7.5rem_1fr] gap-2">
            <Select id="pa-phone-dial" aria-label={t('prearrival.transferDialCodeAria')} value={phoneDial} onChange={(e) => setPhoneDial(e.target.value)}>
              {DIAL_CODES.map((option) => (
                <option key={option.dial} value={option.dial}>
                  <span className="flex items-center gap-1.5">
                    <CountryFlag iso2={option.iso2} title={option.name} />
                    {option.dial} {option.name}
                  </span>
                </option>
              ))}
            </Select>
            <Input id="pa-phone" type="tel" required value={phoneRest} onChange={(e) => setPhoneRest(e.target.value)} />
          </div>
        </FieldGroup>
        {direction === 'departure' ? (
          <p className="-mt-1 mb-2 text-xs text-muted">{t('prearrival.transferRoomOrBookingHint')}</p>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <FieldGroup>
            <Label htmlFor="pa-room">{direction === 'departure' ? t('prearrival.room') : t('prearrival.roomOptional')}</Label>
            <Input id="pa-room" value={room} onChange={(e) => setRoom(e.target.value)} />
          </FieldGroup>
          <FieldGroup>
            <Label htmlFor="pa-booking" required={direction === 'arrival'}>{t('prearrival.booking')}</Label>
            <Input id="pa-booking" value={bookingRef} onChange={(e) => setBookingRef(e.target.value)} />
          </FieldGroup>
        </div>
        <FieldGroup>
          <Label htmlFor="pa-transfer-notes">{t('prearrival.notesOptional')}</Label>
          <Textarea id="pa-transfer-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FieldGroup>

        <div className="mb-3 rounded-sm bg-surface-2 px-3 py-2.5 text-xs text-muted">
          <p className="font-medium text-foreground">{t('prearrival.transferCancellationPolicy')}</p>
          <p>{(routeChoice !== 'other' ? selectedRoute?.cancellation_policy?.trim() : '') || t('prearrival.transferCancellationPolicyGeneric')}</p>
        </div>

        <p className="mb-3 text-xs text-muted">{t('prearrival.transferRequestNote')}</p>

        <label htmlFor="pa-accept-cancellation-policy" className="mb-3 flex items-start gap-2 text-xs text-foreground">
          <Checkbox id="pa-accept-cancellation-policy" checked={policyAccepted} onCheckedChange={setPolicyAccepted} />
          {t('prearrival.acceptCancellationPolicy')}
        </label>

        <FieldError>{error ?? undefined}</FieldError>
        <Button type="button" disabled={!canSubmit} className="mt-2 w-full" onClick={onSubmit}>
          {pending ? t('flow.sendPending') : t('prearrival.send')}
        </Button>
      </CardBody>
    </Card>
  )
}

function PreArrivalDiningForm({ onBack, onSubmitted }: { onBack: () => void; onSubmitted: (id: string) => void }) {
  const { t } = useLocale()
  const contact = useContactState()
  const [restaurants, setRestaurants] = useState<DiningRestaurant[] | null>(null)
  const [restaurantId, setRestaurantId] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [partySize, setPartySize] = useState(2)
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchDiningCatalog()
      .then(({ restaurants }) => {
        setRestaurants(restaurants)
        setRestaurantId((current) => current || (restaurants[0]?.id ?? ''))
      })
      .catch(() => setRestaurants([]))
  }, [])

  async function onSubmit() {
    setPending(true)
    setError(null)
    try {
      const id = await createDiningReservationRequestPrestay(contactInput(contact), restaurantId, date, time, partySize, note.trim() || null)
      onSubmitted(id)
    } catch {
      setError(t('prearrival.sendError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <FormHeading title={t('directory.dining')} onBack={onBack} />
      <CardBody>
        <FieldGroup>
          <Label htmlFor="pa-dining-restaurant" required>{t('prearrival.restaurant')}</Label>
          <Select id="pa-dining-restaurant" value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)}>
            {(restaurants ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-dining-date" required>{t('prearrival.date')}</Label>
          <Input id="pa-dining-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-dining-time" required>{t('prearrival.time')}</Label>
          <Input id="pa-dining-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-dining-pax" required>{t('prearrival.pax')}</Label>
          <Input id="pa-dining-pax" type="number" min={1} max={20} required value={partySize} onChange={(e) => setPartySize(Math.max(1, Number(e.target.value) || 1))} />
        </FieldGroup>
        <ContactFields contact={contact} />
        <FieldGroup>
          <Label htmlFor="pa-dining-note">{t('prearrival.notesOptional')}</Label>
          <Textarea id="pa-dining-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </FieldGroup>
        <FieldError>{error ?? undefined}</FieldError>
        <Button
          type="button"
          disabled={pending || !restaurantId || !date || !time || !contact.name.trim() || !contact.email.trim() || !contact.phone.trim()}
          className="mt-2 w-full"
          onClick={onSubmit}
        >
          {pending ? t('flow.sendPending') : t('prearrival.send')}
        </Button>
      </CardBody>
    </Card>
  )
}

function PreArrivalExperienceForm({ onBack, onSubmitted }: { onBack: () => void; onSubmitted: (id: string) => void }) {
  const { t } = useLocale()
  const contact = useContactState()
  const [experiences, setExperiences] = useState<Experience[] | null>(null)
  const [experienceId, setExperienceId] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [partySize, setPartySize] = useState(2)
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchExperiencesCatalog()
      .then(({ experiences }) => {
        setExperiences(experiences)
        setExperienceId((current) => current || (experiences[0]?.id ?? ''))
      })
      .catch(() => setExperiences([]))
  }, [])

  async function onSubmit() {
    setPending(true)
    setError(null)
    try {
      const id = await createExperienceReservationRequestPrestay(contactInput(contact), experienceId, date, time, partySize, note.trim() || null)
      onSubmitted(id)
    } catch {
      setError(t('prearrival.sendError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <FormHeading title={t('directory.experiences')} onBack={onBack} />
      <CardBody>
        <FieldGroup>
          <Label htmlFor="pa-experience" required>{t('prearrival.experience')}</Label>
          <Select id="pa-experience" value={experienceId} onChange={(e) => setExperienceId(e.target.value)}>
            {(experiences ?? []).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-experience-date" required>{t('prearrival.date')}</Label>
          <Input id="pa-experience-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-experience-time" required>{t('prearrival.time')}</Label>
          <Input id="pa-experience-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="pa-experience-pax" required>{t('prearrival.pax')}</Label>
          <Input id="pa-experience-pax" type="number" min={1} max={20} required value={partySize} onChange={(e) => setPartySize(Math.max(1, Number(e.target.value) || 1))} />
        </FieldGroup>
        <ContactFields contact={contact} />
        <FieldGroup>
          <Label htmlFor="pa-experience-note">{t('prearrival.notesOptional')}</Label>
          <Textarea id="pa-experience-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </FieldGroup>
        <FieldError>{error ?? undefined}</FieldError>
        <Button
          type="button"
          disabled={pending || !experienceId || !date || !time || !contact.name.trim() || !contact.email.trim() || !contact.phone.trim()}
          className="mt-2 w-full"
          onClick={onSubmit}
        >
          {pending ? t('flow.sendPending') : t('prearrival.send')}
        </Button>
      </CardBody>
    </Card>
  )
}

function PreArrivalSpecialForm({ onBack, onSubmitted }: { onBack: () => void; onSubmitted: (id: string) => void }) {
  const { t } = useLocale()
  const contact = useContactState()
  const [specials, setSpecials] = useState<Special[] | null>(null)
  const [specialId, setSpecialId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [note, setNote] = useState('')
  const [requestedDate, setRequestedDate] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchSpecialsCatalog()
      .then(({ specials }) => {
        setSpecials(specials)
        setSpecialId((current) => current || (specials[0]?.id ?? ''))
      })
      .catch(() => setSpecials([]))
  }, [])

  const selected = (specials ?? []).find((s) => s.id === specialId)

  async function onSubmit() {
    setPending(true)
    setError(null)
    try {
      const id = await createSpecialOrderRequestPrestay(
        contactInput(contact),
        specialId,
        selected?.allows_quantity ? quantity : null,
        note.trim() || null,
        requestedDate || null,
        null,
      )
      onSubmitted(id)
    } catch {
      setError(t('prearrival.sendError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <FormHeading title={t('directory.specials')} onBack={onBack} />
      <CardBody>
        <FieldGroup>
          <Label htmlFor="pa-special" required>{t('prearrival.special')}</Label>
          <Select id="pa-special" value={specialId} onChange={(e) => setSpecialId(e.target.value)}>
            {(specials ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </FieldGroup>
        {selected?.allows_quantity ? (
          <FieldGroup>
            <Label htmlFor="pa-special-qty">{t('prearrival.quantity')}</Label>
            <Input id="pa-special-qty" type="number" min={1} max={50} value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))} />
          </FieldGroup>
        ) : null}
        <FieldGroup>
          <Label htmlFor="pa-special-date">{t('prearrival.specialDateOptional')}</Label>
          <Input id="pa-special-date" type="date" value={requestedDate} onChange={(e) => setRequestedDate(e.target.value)} />
        </FieldGroup>
        <ContactFields contact={contact} />
        <FieldGroup>
          <Label htmlFor="pa-special-note">{t('prearrival.notesOptional')}</Label>
          <Textarea id="pa-special-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </FieldGroup>
        <FieldError>{error ?? undefined}</FieldError>
        <Button
          type="button"
          disabled={pending || !specialId || !contact.name.trim() || !contact.email.trim() || !contact.phone.trim()}
          className="mt-2 w-full"
          onClick={onSubmit}
        >
          {pending ? t('flow.sendPending') : t('prearrival.send')}
        </Button>
      </CardBody>
    </Card>
  )
}

// Shown right after a successful submit -- the tracking link is the only
// way back to this request later (there's no token/login tying it to this
// browser), so it's front and center, not buried in fine print. Transfer
// shares this same /pre-arrivo/<module>/<id> path rather than the existing
// /trasferimento/<id> one: that page's get_transfer_tracking only knows
// about accepted, promoted `transfers` jobs, not a request that was just
// submitted (see guest-api.ts's own getTransferRequestTracking).
export function PreArrivalConfirmation({ module, id, onDone }: { module: PreArrivalSlug; id: string; onDone: () => void }) {
  const { t } = useLocale()
  const path = `/pre-arrivo/${module}/${id}`
  const url = `${window.location.origin}${path}`
  return (
    <Card>
      <CardBody className="flex flex-col items-center gap-3 py-8 text-center">
        <CheckCircle2 className="h-10 w-10 text-ok-ink" />
        <p className="text-base font-semibold text-foreground">{t('prearrival.confirmTitle')}</p>
        <p className="text-sm text-muted">{t('prearrival.confirmBody')}</p>
        <a href={path} className="w-full break-all rounded-md bg-surface-2 px-3 py-2 text-xs font-medium text-accent hover:underline">
          {url}
        </a>
        <Button type="button" variant="outline" onClick={onDone} className="mt-2">
          {t('prearrival.confirmDone')}
        </Button>
      </CardBody>
    </Card>
  )
}
