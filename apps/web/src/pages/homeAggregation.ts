import type { SupabaseClient } from '@supabase/supabase-js'

// "Servizi di oggi" + "Da fare oggi" -- a cross-module read of what's
// actually happening today and what still needs a decision, built straight
// on top of each module's own tables (the same RLS every module's own
// api.ts already relies on; this file adds no new permissions). Kept
// separate from each module's own api.ts: those own the full CRUD surface
// for their table, this file only ever reads a narrow "today" slice of
// several of them at once and normalizes it into one shape Home can render
// without knowing module-specific column names.

export type HomeModuleSlug = 'guest_requests' | 'transfers' | 'dining' | 'experiences' | 'specials'

export const HOME_MODULE_PATH: Record<HomeModuleSlug, string> = {
  guest_requests: '/housekeeping',
  transfers: '/transfer',
  dining: '/dining',
  experiences: '/experiences',
  specials: '/specials',
}

export const HOME_MODULE_LABEL: Record<HomeModuleSlug, string> = {
  guest_requests: 'Room Request',
  transfers: 'Transfer',
  dining: 'Ristorazione',
  experiences: 'Esperienze',
  specials: 'Specials',
}

export type StatusTone = 'red' | 'amber' | 'green' | 'slate'

export interface HomeDetailField {
  label: string
  value: string
}

// One row of "Servizi di oggi" -- every module's own row shape collapses
// into this before it ever reaches the table component, so that component
// never needs to know a dining reservation's columns differ from a transfer
// request's.
export interface HomeServiceItem {
  id: string
  module: HomeModuleSlug
  time: string | null
  room: string | null
  guest: string | null
  title: string
  statusLabel: string
  statusTone: StatusTone
  detail: HomeDetailField[]
  // Opens the exact record this row is about, in a new tab -- ?open=<id> on
  // Transfer/Dining/Experiences/Specials (each module's own Tab component),
  // ?highlight=<id> on Housekeeping (RequestQueue has no separate detail
  // view -- see its own highlight effect), both via HOME_MODULE_PATH.
  openHref: string
}

export type HomeTodoActionKind =
  | 'claim_guest_request'
  | 'claim_special_order'
  | 'accept_transfer_request'
  | 'assign_transfer_taxi'
  | 'confirm_dining'
  | 'confirm_experience'

export interface HomeTodoItem {
  id: string
  summary: string
  detail: HomeDetailField[]
  openHref: string
}

export interface HomeTodoGroup {
  key: string
  module: HomeModuleSlug | 'smart_inbox' | 'shifts'
  label: string
  urgent: boolean
  items: HomeTodoItem[]
  // null => read-only group (Smart Inbox replies and shift approvals need
  // their own module's own flow, not a one-click action from Home).
  actionKind: HomeTodoActionKind | null
  actionLabel: string | null
}

function timeOnly(value: string | null): string | null {
  return value ? value.slice(0, 5) : null
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function minutesSince(iso: string): number {
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
}

// Same 4 internal teams every module's own assigned_department reuses by
// name (see transfers/types.ts's own comment) -- duplicated here rather
// than imported, matching this codebase's per-module self-containment.
const DEPARTMENT_LABELS: Record<string, string> = {
  reception: 'Reception',
  housekeeping: 'Housekeeping',
  maintenance: 'Maintenance',
  porter: 'Portineria',
}

export interface HomeHotelIds {
  guestRequests: string | null
  transfers: string | null
  dining: string | null
  experiences: string | null
  specials: string | null
}

// ---------------------------------------------------------------------------
// Housekeeping -- guest_requests, queried directly (no separate RPC/export
// needed: this table lives in the same database every other module reads
// through the shared client, same as Dining's own cross-reads of
// service_partners).
// ---------------------------------------------------------------------------

interface GuestRequestRow {
  id: string
  room_number: string
  status: 'requested' | 'in_progress' | 'completed' | 'cancelled'
  urgent: boolean
  quantity: number | null
  note: string | null
  accepted_at: string | null
  created_at: string
  assigned_department: string | null
  request_types: { name: string; name_i18n: Record<string, string> } | { name: string; name_i18n: Record<string, string> }[] | null
}

function requestTypeName(row: GuestRequestRow): string {
  const rt = Array.isArray(row.request_types) ? row.request_types[0] : row.request_types
  return rt?.name ?? 'Richiesta'
}

async function loadGuestRequestsActive(client: SupabaseClient, hotelId: string): Promise<GuestRequestRow[]> {
  const { data, error } = await client
    .from('guest_requests')
    .select('id, room_number, status, urgent, quantity, note, accepted_at, created_at, assigned_department, request_types(name, name_i18n)')
    .eq('hotel_id', hotelId)
    .in('status', ['requested', 'in_progress'])
    .order('created_at')
  if (error) throw error
  return (data ?? []) as unknown as GuestRequestRow[]
}

function guestRequestServiceItem(row: GuestRequestRow): HomeServiceItem {
  const stalled = row.status === 'in_progress' && row.accepted_at ? minutesSince(row.accepted_at) >= 10 : false
  const statusLabel = row.status === 'in_progress' ? (stalled ? 'In stallo' : 'Presa in carico') : 'In attesa'
  return {
    id: row.id,
    module: 'guest_requests',
    time: null,
    room: row.room_number,
    guest: null,
    title: requestTypeName(row) + (row.quantity && row.quantity > 1 ? ` ×${row.quantity}` : ''),
    statusLabel,
    statusTone: row.urgent || stalled ? 'red' : 'amber',
    detail: [
      { label: 'Reparto', value: row.assigned_department ? DEPARTMENT_LABELS[row.assigned_department] ?? row.assigned_department : 'Non assegnato' },
      { label: 'Ricevuta', value: `${minutesSince(row.created_at)} min fa` },
      ...(row.note ? [{ label: 'Note', value: row.note }] : []),
    ],
    // ?highlight=<id>: RequestQueue has no separate detail view (the row
    // itself is the detail) -- this lands on whichever of Nuove/In corso
    // the request is actually in, scrolls to its row and flashes it. See
    // that component's own highlight effect.
    openHref: `${HOME_MODULE_PATH.guest_requests}?highlight=${row.id}`,
  }
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

export interface HomeAggregationContext {
  hotelIds: HomeHotelIds
  // Which modules this hotel actually has enabled -- a null hotelId already
  // implies "skip it", but kept explicit so a future caller doesn't have to
  // infer module availability from id presence.
  enabled: Set<HomeModuleSlug>
}

export async function loadHomeServices(client: SupabaseClient, ctx: HomeAggregationContext): Promise<HomeServiceItem[]> {
  const today = todayIso()
  const items: HomeServiceItem[] = []

  const tasks: PromiseLike<void>[] = []

  if (ctx.enabled.has('guest_requests') && ctx.hotelIds.guestRequests) {
    tasks.push(
      loadGuestRequestsActive(client, ctx.hotelIds.guestRequests).then((rows) => {
        for (const row of rows) items.push(guestRequestServiceItem(row))
      }),
    )
  }

  if (ctx.enabled.has('transfers') && ctx.hotelIds.transfers) {
    const hotelId = ctx.hotelIds.transfers
    tasks.push(
      client
        .from('transfer_requests')
        .select('id, status, guest_first_name, guest_last_name, room_number, pax, transfer_date, transfer_time, direction, route_from, route_to')
        .eq('hotel_id', hotelId)
        .eq('status', 'pending')
        .then(({ data, error }) => {
          if (error) throw error
          for (const row of (data ?? []) as Record<string, unknown>[]) {
            items.push({
              id: row.id as string,
              module: 'transfers',
              time: timeOnly(row.transfer_time as string),
              room: (row.room_number as string | null) ?? null,
              guest: `${row.guest_first_name as string} ${row.guest_last_name as string}`,
              title: `${row.route_from as string} → ${row.route_to as string}`,
              statusLabel: 'Da accettare',
              statusTone: 'amber',
              detail: [
                { label: 'Pax', value: String(row.pax) },
                { label: 'Data', value: new Date(`${row.transfer_date as string}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' }) },
                { label: 'Direzione', value: row.direction === 'arrival' ? 'Arrivo' : 'Partenza' },
              ],
              openHref: `${HOME_MODULE_PATH.transfers}?tab=richieste&open=${row.id as string}`,
            })
          }
        }),
    )
    tasks.push(
      client
        .from('transfers')
        .select('id, status, taxi_company_id, guest_first_name, guest_last_name, room_number, pax, transfer_time, route_from, route_to')
        .eq('hotel_id', hotelId)
        .eq('transfer_date', today)
        .not('status', 'in', '(completed,cancelled)')
        .then(({ data, error }) => {
          if (error) throw error
          for (const row of (data ?? []) as Record<string, unknown>[]) {
            const status = row.status as string
            // 'awaiting_taxi' covers two different situations: no company
            // assigned yet (staff action needed, "Da assegnare" below) vs.
            // a company already assigned and the transfer is just waiting
            // on ITS OWN confirmation (nothing left for staff to do here).
            const needsAssignment = status === 'awaiting_taxi' && !row.taxi_company_id
            const statusLabel = needsAssignment ? 'Da assegnare'
              : status === 'awaiting_taxi' ? 'Assegnato, in attesa taxi'
              : status === 'confirmed' ? 'Confermato dal taxi'
              : status === 'rejected_by_taxi' ? 'Rifiutato dal taxi'
              : status
            items.push({
              id: row.id as string,
              module: 'transfers',
              time: timeOnly(row.transfer_time as string),
              room: (row.room_number as string | null) ?? null,
              guest: `${row.guest_first_name as string} ${row.guest_last_name as string}`,
              title: `${row.route_from as string} → ${row.route_to as string}`,
              statusLabel,
              statusTone: needsAssignment || status === 'rejected_by_taxi' ? 'amber' : status === 'confirmed' ? 'green' : 'slate',
              detail: [{ label: 'Pax', value: String(row.pax) }],
              openHref: `${HOME_MODULE_PATH.transfers}?tab=transfer&open=${row.id as string}`,
            })
          }
        }),
    )
  }

  if (ctx.enabled.has('dining') && ctx.hotelIds.dining) {
    const hotelId = ctx.hotelIds.dining
    tasks.push(
      client
        .from('restaurant_reservation_requests')
        // restaurants!restaurant_reservation_requests_restaurant_id_fkey: this
        // table also carries a second (same-hotel-guard) FK to restaurants,
        // so PostgREST can't infer which one to embed without the hint.
        .select('id, confirmation_status, guest_name, room_number, party_size, reservation_time, restaurant_id, custom_restaurant_name, restaurants!restaurant_reservation_requests_restaurant_id_fkey(name)')
        .eq('hotel_id', hotelId)
        .eq('reservation_date', today)
        .not('confirmation_status', 'in', '(cancelled,declined)')
        .then(({ data, error }) => {
          if (error) throw error
          for (const row of (data ?? []) as Record<string, unknown>[]) {
            const restaurantRel = row.restaurants as { name: string } | { name: string }[] | null
            const restaurantName = (Array.isArray(restaurantRel) ? restaurantRel[0]?.name : restaurantRel?.name)
              ?? (row.custom_restaurant_name as string | null) ?? '—'
            const status = row.confirmation_status as string
            items.push({
              id: row.id as string,
              module: 'dining',
              time: timeOnly(row.reservation_time as string),
              room: (row.room_number as string | null) ?? null,
              guest: row.guest_name as string,
              title: `${restaurantName}, ${row.party_size as number} persone`,
              statusLabel: status === 'confirmed' ? 'Confermata' : 'Da confermare',
              statusTone: status === 'confirmed' ? 'green' : 'amber',
              detail: [{ label: 'Persone', value: String(row.party_size) }],
              openHref: `${HOME_MODULE_PATH.dining}?open=${row.id as string}`,
            })
          }
        }),
    )
  }

  if (ctx.enabled.has('experiences') && ctx.hotelIds.experiences) {
    const hotelId = ctx.hotelIds.experiences
    tasks.push(
      client
        .from('experience_reservation_requests')
        .select('id, confirmation_status, guest_name, room_number, party_size, reservation_time, experiences(name)')
        .eq('hotel_id', hotelId)
        .eq('reservation_date', today)
        .not('confirmation_status', 'in', '(cancelled,declined)')
        .then(({ data, error }) => {
          if (error) throw error
          for (const row of (data ?? []) as Record<string, unknown>[]) {
            const experienceRel = row.experiences as { name: string } | { name: string }[] | null
            const experienceName = (Array.isArray(experienceRel) ? experienceRel[0]?.name : experienceRel?.name) ?? '—'
            const status = row.confirmation_status as string
            items.push({
              id: row.id as string,
              module: 'experiences',
              time: timeOnly(row.reservation_time as string),
              room: (row.room_number as string | null) ?? null,
              guest: row.guest_name as string,
              title: `${experienceName}, ${row.party_size as number} persone`,
              statusLabel: status === 'confirmed' ? 'Confermata' : 'Da confermare',
              statusTone: status === 'pending' ? 'amber' : 'green',
              detail: [{ label: 'Persone', value: String(row.party_size) }],
              openHref: `${HOME_MODULE_PATH.experiences}?open=${row.id as string}`,
            })
          }
        }),
    )
  }

  if (ctx.enabled.has('specials') && ctx.hotelIds.specials) {
    const hotelId = ctx.hotelIds.specials
    tasks.push(
      client
        .from('special_orders')
        .select('id, status, guest_name, room_number, quantity, note, requested_time, specials(name)')
        .eq('hotel_id', hotelId)
        .in('status', ['requested', 'in_progress'])
        .or(`requested_date.is.null,requested_date.eq.${today}`)
        .then(({ data, error }) => {
          if (error) throw error
          for (const row of (data ?? []) as Record<string, unknown>[]) {
            const specialRel = row.specials as { name: string } | { name: string }[] | null
            const specialName = (Array.isArray(specialRel) ? specialRel[0]?.name : specialRel?.name) ?? 'Ordine'
            const status = row.status as string
            items.push({
              id: row.id as string,
              module: 'specials',
              time: timeOnly(row.requested_time as string | null),
              room: (row.room_number as string | null) ?? null,
              guest: row.guest_name as string,
              title: specialName + (row.quantity && (row.quantity as number) > 1 ? ` ×${row.quantity}` : ''),
              statusLabel: status === 'in_progress' ? 'Presa in carico' : 'Richiesto',
              statusTone: 'amber',
              detail: row.note ? [{ label: 'Note', value: row.note as string }] : [],
              openHref: `${HOME_MODULE_PATH.specials}?open=${row.id as string}`,
            })
          }
        }),
    )
  }

  await Promise.all(tasks)

  items.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
  return items
}

// ---------------------------------------------------------------------------
// "Da fare oggi" -- grouped from the SAME rows loadHomeServices already
// fetched for the "needs action" ones, plus Smart Inbox/Turni which have no
// place in "Servizi di oggi" (not a room/booking service).
// ---------------------------------------------------------------------------

export interface SmartInboxTodoRow {
  id: string
  from_name: string | null
  from_address: string | null
  subject: string | null
  summary: string | null
  category: string | null
  urgency: string | null
  received_at: string
}

export interface VacationTodoRow {
  id: string
  staffName: string
  start: string
  end: string
}

export async function loadHomeTodo(
  client: SupabaseClient,
  ctx: HomeAggregationContext,
  services: HomeServiceItem[],
  opts: { propertyId: string | null; includeSmartInbox: boolean; includeVacations: boolean },
): Promise<HomeTodoGroup[]> {
  const groups: HomeTodoGroup[] = []

  // Housekeeping: urgent/stalled first (each its own group, one row), then
  // the rest grouped together.
  const hkItems = services.filter((item) => item.module === 'guest_requests')
  const hkUrgent = hkItems.filter((item) => item.statusTone === 'red')
  const hkNormal = hkItems.filter((item) => item.statusTone !== 'red')
  for (const item of hkUrgent) {
    groups.push({
      key: `hk-urgent-${item.id}`,
      module: 'guest_requests',
      label: `${item.title} — Camera ${item.room ?? '—'}`,
      urgent: true,
      items: [{ id: item.id, summary: item.title, detail: item.detail, openHref: item.openHref }],
      actionKind: 'claim_guest_request',
      actionLabel: 'Prendi in carico',
    })
  }
  if (hkNormal.length > 0) {
    groups.push({
      key: 'hk-normal',
      module: 'guest_requests',
      label: `${hkNormal.length} richieste Room Request in attesa`,
      urgent: false,
      items: hkNormal.map((item) => ({ id: item.id, summary: `Camera ${item.room ?? '—'} · ${item.title}`, detail: item.detail, openHref: item.openHref })),
      actionKind: 'claim_guest_request',
      actionLabel: 'Prendi in carico',
    })
  }

  // Transfer: pending requests (accept) and awaiting-taxi (assign) are
  // different actions, so they're always two separate groups.
  const transferRequests = services.filter((item) => item.module === 'transfers' && item.statusLabel === 'Da accettare')
  if (transferRequests.length > 0) {
    groups.push({
      key: 'transfer-requests',
      module: 'transfers',
      label: `${transferRequests.length} richieste transfer da accettare`,
      urgent: false,
      items: transferRequests.map((item) => ({ id: item.id, summary: `${item.guest ?? ''} · ${item.title}`, detail: item.detail, openHref: item.openHref })),
      actionKind: 'accept_transfer_request',
      actionLabel: 'Accetta',
    })
  }
  const transferUnassigned = services.filter((item) => item.module === 'transfers' && item.statusLabel === 'Da assegnare')
  for (const item of transferUnassigned) {
    groups.push({
      key: `transfer-taxi-${item.id}`,
      module: 'transfers',
      label: `Transfer ${item.time ?? ''} ancora senza taxi`.trim(),
      urgent: false,
      items: [{ id: item.id, summary: `${item.guest ?? ''} · ${item.title}`, detail: item.detail, openHref: item.openHref }],
      actionKind: 'assign_transfer_taxi',
      actionLabel: 'Assegna',
    })
  }

  const diningPending = services.filter((item) => item.module === 'dining' && item.statusTone === 'amber')
  if (diningPending.length > 0) {
    groups.push({
      key: 'dining-pending',
      module: 'dining',
      label: `${diningPending.length} prenotazioni cena da confermare`,
      urgent: false,
      items: diningPending.map((item) => ({ id: item.id, summary: `${item.time ?? ''} · ${item.title}`.trim(), detail: item.detail, openHref: item.openHref })),
      actionKind: 'confirm_dining',
      actionLabel: 'Conferma',
    })
  }

  const experiencesPending = services.filter((item) => item.module === 'experiences' && item.statusTone === 'amber')
  if (experiencesPending.length > 0) {
    groups.push({
      key: 'experiences-pending',
      module: 'experiences',
      label: `${experiencesPending.length} prenotazioni esperienze da confermare`,
      urgent: false,
      items: experiencesPending.map((item) => ({ id: item.id, summary: `${item.time ?? ''} · ${item.title}`.trim(), detail: item.detail, openHref: item.openHref })),
      actionKind: 'confirm_experience',
      actionLabel: 'Conferma',
    })
  }

  const specialsPending = services.filter((item) => item.module === 'specials')
  if (specialsPending.length > 0) {
    groups.push({
      key: 'specials-pending',
      module: 'specials',
      label: `${specialsPending.length} ordini Specials da processare`,
      urgent: false,
      items: specialsPending.map((item) => ({ id: item.id, summary: `Camera ${item.room ?? '—'} · ${item.title}`, detail: item.detail, openHref: item.openHref })),
      actionKind: 'claim_special_order',
      actionLabel: 'Prendi in carico',
    })
  }

  if (opts.includeSmartInbox && opts.propertyId) {
    const { data, error } = await client
      .from('smart_inbox_messages')
      .select('id, from_name, from_address, subject, summary, category, urgency, received_at')
      .eq('property_id', opts.propertyId)
      .in('status', ['draft_ready', 'needs_attention'])
      .order('received_at', { ascending: false })
      .limit(20)
    if (error) throw error
    const rows = (data ?? []) as SmartInboxTodoRow[]
    const urgentRows = rows.filter((row) => row.urgency === 'high' || row.category === 'complaint')
    const otherRows = rows.filter((row) => !(row.urgency === 'high' || row.category === 'complaint'))
    for (const row of urgentRows) {
      groups.push({
        key: `inbox-${row.id}`,
        module: 'smart_inbox',
        label: `${row.category === 'complaint' ? 'Reclamo' : 'Email urgente'} — ${row.from_name ?? row.from_address ?? 'Ospite'}`,
        urgent: true,
        items: [{
          id: row.id,
          summary: row.subject ?? row.summary ?? '—',
          detail: [
            { label: 'Oggetto', value: row.subject ?? row.summary ?? '—' },
            { label: 'Ricevuta', value: `${minutesSince(row.received_at)} min fa` },
          ],
          openHref: '/smart-inbox',
        }],
        actionKind: null,
        actionLabel: 'Rispondi',
      })
    }
    if (otherRows.length > 0) {
      groups.push({
        key: 'inbox-drafts',
        module: 'smart_inbox',
        label: `${otherRows.length} bozze di risposta pronte da inviare`,
        urgent: false,
        items: otherRows.map((row) => ({
          id: row.id,
          summary: row.subject ?? row.summary ?? '—',
          detail: [{ label: 'Ricevuta', value: `${minutesSince(row.received_at)} min fa` }],
          openHref: '/smart-inbox',
        })),
        actionKind: null,
        actionLabel: 'Apri',
      })
    }
  }

  if (opts.includeVacations && opts.propertyId) {
    // Two hops: shift_vacation_periods.staff_profile_id -> shift_staff_profiles
    // (no name of its own) -> profiles.full_name, same chain shiftLiveData.ts
    // itself walks for the planner's own staff names.
    const { data, error } = await client
      .from('shift_vacation_periods')
      .select('id, start_date, end_date, shift_staff_profiles(profiles(full_name))')
      .eq('property_id', opts.propertyId)
      .eq('status', 'pending')
      .order('start_date')
    if (error) throw error
    type VacationRow = {
      id: string
      start_date: string
      end_date: string
      shift_staff_profiles: { profiles: { full_name: string } | { full_name: string }[] | null } | { profiles: { full_name: string } | { full_name: string }[] | null }[] | null
    }
    const rows = (data ?? []) as unknown as VacationRow[]
    if (rows.length > 0) {
      groups.push({
        key: 'shifts-vacations',
        module: 'shifts',
        label: `${rows.length} richieste ferie in attesa di approvazione`,
        urgent: false,
        items: rows.map((row) => {
          const staffRel = Array.isArray(row.shift_staff_profiles) ? row.shift_staff_profiles[0] : row.shift_staff_profiles
          const profilesRel = staffRel?.profiles
          const staffName = (Array.isArray(profilesRel) ? profilesRel[0]?.full_name : profilesRel?.full_name) ?? 'Membro del team'
          return {
            id: row.id,
            summary: `${staffName} · ${row.start_date} – ${row.end_date}`,
            detail: [{ label: 'Periodo', value: `${row.start_date} – ${row.end_date}` }],
            openHref: '/turni',
          }
        }),
        actionKind: null,
        actionLabel: 'Apri',
      })
    }
  }

  return groups
}

// ---------------------------------------------------------------------------
// Housekeeping's own "Prendi in carico" -- mirrors staff-api.ts's own
// claimRequest exactly (same table, same guarded transition), but
// implemented here directly against guest_requests rather than importing
// it: that function isn't part of @homisuite/housekeeping-module's public
// surface (see its src/index.ts), and this write is simple enough not to
// need it. Resolves the signed-in person's own housekeeping staff_profiles
// row first -- an account with none (e.g. an owner/admin-only login) simply
// can't claim one, same as the module's own "no-profile" gate.
export async function claimGuestRequestForHome(client: SupabaseClient, requestId: string, hotelId: string, authUserId: string): Promise<void> {
  const { data: staffRow, error: staffError } = await client
    .from('staff_profiles')
    .select('id')
    .eq('auth_user_id', authUserId)
    .eq('hotel_id', hotelId)
    .eq('active', true)
    .maybeSingle()
  if (staffError) throw staffError
  if (!staffRow) throw new Error('no_housekeeping_staff_profile')

  const { data, error } = await client
    .from('guest_requests')
    .update({ status: 'in_progress', accepted_by: (staffRow as { id: string }).id, accepted_at: new Date().toISOString() })
    .eq('id', requestId)
    .eq('status', 'requested')
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('already_claimed')
}
