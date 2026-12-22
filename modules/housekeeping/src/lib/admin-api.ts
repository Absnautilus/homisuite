import { supabase } from '@/lib/supabase'
import { hotelFilter, realtimeHotelFilter } from '@/lib/hotel-query-scope'
import { sortJobTitlesReceptionFirst } from '@/lib/format'
import type { Department, StaffDepartment, StaffRole } from '@/lib/types'

export interface Room {
  id: string
  room_number: string
  active: boolean
}

export async function listRooms(hotelId: string): Promise<Room[]> {
  const query = supabase.from('rooms').select('id, room_number, active').order('room_number')
  const { data, error } = await query.eq(...hotelFilter(hotelId))
  if (error) throw error
  return data ?? []
}

export async function createRoom(roomNumber: string): Promise<void> {
  const { error } = await supabase.from('rooms').insert({ room_number: roomNumber })
  if (error) throw error
}

export async function setRoomActive(id: string, active: boolean): Promise<void> {
  const { data, error } = await supabase.from('rooms').update({ active }).eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('room_active_update_not_applied')
}

// stays.room_id has a plain foreign key with no ON DELETE clause, so Postgres
// rejects (23503) deleting a room that any stay -- current or historical --
// still references. That's the intended guardrail: a room with usage
// history should be deactivated, not deleted.
export async function deleteRoom(id: string): Promise<void> {
  const { data, error } = await supabase.from('rooms').delete().eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('room_delete_not_applied')
}

// Undo for deleteRoom -- re-inserts the exact row (same id) the caller
// captured just before deleting it.
export async function restoreRoom(room: Room): Promise<void> {
  const { error } = await supabase.from('rooms').insert(room)
  if (error) throw error
}

// So another admin adding/toggling a room from a second device/tab shows
// up here without a manual refresh -- same invalidate-and-refetch shape as
// staff-api.ts's subscribeToQueue/subscribeToRoster.
export function subscribeToRooms(hotelId: string, onChange: () => void) {
  const channel = supabase
    .channel(`rooms-admin-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: realtimeHotelFilter(hotelId) }, onChange)
    .subscribe()
  return () => {
    supabase.removeChannel(channel)
  }
}

export interface Hotel {
  id: string
  name: string
}

export async function listHotels(): Promise<Hotel[]> {
  const { data, error } = await supabase.from('hotels').select('id, name').order('name')
  if (error) throw error
  return data ?? []
}

export interface OperatorSummary {
  id: string
  name: string
  role: StaffRole
  department: StaffDepartment | null
  login_username: string | null
  active: boolean
}

// hotelId scopes the roster to a single hotel -- required by embedded mode,
// where the shell has already selected one property and a master's RLS-wide
// read access must not leak other properties' rosters into that view.
// Standalone mode omits it deliberately: a master there manages every hotel
// from one screen, which is the existing, intended standalone behavior.
//
// Admin Master itself is filtered out whenever hotelId is given (a
// hotel-scoped view): it doesn't belong to any one property, and must
// never appear inside a hotel's own staff list even though its RLS access
// spans every property. Standalone mode's own master-wide listing is left
// alone -- that view is master managing the platform, not a hotel roster.
export async function listStaff(hotelId?: string): Promise<OperatorSummary[]> {
  const query = supabase
    .from('staff_profiles')
    .select('id, name, role, department, login_username, active')
    .order('name')
  const { data, error } = await (hotelId ? query.eq(...hotelFilter(hotelId)) : query)
  if (error) throw error
  return hotelId ? (data ?? []).filter((person) => person.role !== 'master') : (data ?? [])
}

// create-staff-account's own 'operatore' branch stays open on an embedded
// hotel (unlike 'admin', which Team now owns exclusively) -- see that
// function's header comment. hotelId is only needed for a master's
// standalone, cross-hotel view; an embedded caller's own hotel is resolved
// server-side from their staff_profiles row regardless of what's sent here.
export interface CreateOperatorAccountInput {
  hotelId?: string
  name: string
  department: StaffDepartment
  username: string
  pin: string
}

export async function createOperatorAccount(input: CreateOperatorAccountInput): Promise<void> {
  const { error } = await supabase.functions.invoke('create-staff-account', {
    body: {
      role: 'operatore',
      hotelId: input.hotelId,
      name: input.name,
      department: input.department,
      username: input.username,
      pin: input.pin,
    },
  })
  if (error) throw await invokeErrorMessage(error)
}

// client.functions.invoke()'s error on a non-2xx response is a
// FunctionsHttpError whose own .message is always the fixed string "Edge
// Function returned a non-2xx status code" -- the function's actual JSON
// error body (e.g. { error: "invalid_input" }) lives on .context, the raw
// Response, unread by default. Mirrors packages/core-sdk/src/team.ts's own
// invokeErrorMessage (this module doesn't depend on core-sdk).
async function invokeErrorMessage(error: unknown): Promise<Error> {
  const context = (error as { context?: unknown } | null)?.context
  if (context instanceof Response) {
    try {
      const body = await context.clone().json()
      if (body && typeof (body as { error?: unknown }).error === 'string') {
        return new Error((body as { error: string }).error)
      }
    } catch {
      // response body wasn't JSON (or already consumed) -- fall through
    }
  }
  return error instanceof Error ? error : new Error(String(error))
}

export async function setStaffActive(id: string, active: boolean): Promise<void> {
  const { data, error } = await supabase.from('staff_profiles').update({ active }).eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('staff_active_update_not_applied')
}

export interface RequestTypeAdmin {
  id: string
  category_id: string
  name: string
  name_i18n: Record<string, string>
  description: string | null
  description_i18n: Record<string, string>
  allows_quantity: boolean
  available_quantity: number | null
  housekeeping_inventory_item_id: string | null
  active: boolean
  sort_order: number
}

export interface HousekeepingInventoryItemOption {
  id: string
  name: string
}

// Bridges hotelId -> the Housekeeping property_id(s) it maps to (see
// housekeeping_inventory_items_for_hotel()'s own comment) -- same
// "reaching this admin screen is the real gate" reasoning as
// listPropertyJobTitles.
export async function listHousekeepingInventoryItems(hotelId: string): Promise<HousekeepingInventoryItemOption[]> {
  const { data, error } = await supabase.rpc('housekeeping_inventory_items_for_hotel', { p_hotel_id: hotelId })
  if (error) throw error
  return data ?? []
}

export interface RequestCategoryAdmin {
  id: string
  name: string
  name_i18n: Record<string, string>
  // Kept for historical/display purposes (old rows, stats grouping) --
  // no longer collected when creating a category; job_title_ids is what
  // actually routes/gates a category's requests now (see
  // 20260917120000_request_categories_job_titles).
  department: Department | null
  active: boolean
  icon: string | null
  job_title_ids: string[]
}

export interface JobTitleOption {
  id: string
  name: string
}

// The module only ever knows the legacy hotelId, never the Core property_id
// (and legacy_property_mapping itself has no policies for authenticated at
// all) -- this RPC bridges that, same shape as the other guest_requests_*
// bridge functions.
export async function listPropertyJobTitles(hotelId: string): Promise<JobTitleOption[]> {
  const { data, error } = await supabase.rpc('guest_requests_property_job_titles', { p_hotel_id: hotelId })
  if (error) throw error
  return sortJobTitlesReceptionFirst(data ?? [])
}

export async function listMenu(hotelId: string): Promise<{ categories: RequestCategoryAdmin[]; types: RequestTypeAdmin[] }> {
  const categoriesRes = await supabase
    .from('request_categories')
    .select('id, name, name_i18n, department, active, icon')
    .order('sort_order')
    .eq(...hotelFilter(hotelId))
  if (categoriesRes.error) throw categoriesRes.error
  const categoryRows = categoriesRes.data ?? []
  if (categoryRows.length === 0) return { categories: [], types: [] }

  const [typesRes, jobTitlesRes] = await Promise.all([
    supabase.from('request_types').select('*').in('category_id', categoryRows.map((category) => category.id)).order('sort_order'),
    supabase.from('request_category_job_titles').select('category_id, job_title_id').in('category_id', categoryRows.map((category) => category.id)),
  ])
  if (typesRes.error) throw typesRes.error
  if (jobTitlesRes.error) throw jobTitlesRes.error

  const jobTitleIdsByCategory = new Map<string, string[]>()
  for (const row of jobTitlesRes.data ?? []) {
    const list = jobTitleIdsByCategory.get(row.category_id) ?? []
    list.push(row.job_title_id)
    jobTitleIdsByCategory.set(row.category_id, list)
  }
  const categories = categoryRows.map((category) => ({ ...category, job_title_ids: jobTitleIdsByCategory.get(category.id) ?? [] }))

  return { categories, types: typesRes.data ?? [] }
}

// Invalidate-and-refetch for listMenu's two tables. request_types has no
// hotel_id of its own (it's scoped indirectly via category_id), so its leg
// of the subscription can't be filtered server-side the way
// request_categories' can -- it fires on every hotel's request_types
// changes, same as any other cross-tenant postgres_changes payload this
// app never reads directly (the callback only triggers a refetch, which
// listMenu's own hotelFilter still scopes correctly; no other hotel's row
// contents ever reach this client).
export function subscribeToMenu(hotelId: string, onChange: () => void) {
  const categoriesChannel = supabase
    .channel(`request_categories-admin-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'request_categories', filter: realtimeHotelFilter(hotelId) }, onChange)
    .subscribe()
  const typesChannel = supabase
    .channel(`request_types-admin-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'request_types' }, onChange)
    .subscribe()
  return () => {
    supabase.removeChannel(categoriesChannel)
    supabase.removeChannel(typesChannel)
  }
}

export async function createRequestCategory(input: { name: string; jobTitleIds: string[] }): Promise<void> {
  const { data, error } = await supabase.from('request_categories').insert({ name: input.name }).select('id').single()
  if (error) throw error
  await setCategoryJobTitles(data.id, input.jobTitleIds)
}

// Replaces the full set of mansioni linked to a category with exactly the
// given list -- simplest correct approach at this scale (a handful of job
// titles per category), no need to diff client-side.
export async function setCategoryJobTitles(categoryId: string, jobTitleIds: string[]): Promise<void> {
  const del = await supabase.from('request_category_job_titles').delete().eq('category_id', categoryId)
  if (del.error) throw del.error
  if (jobTitleIds.length === 0) return
  const ins = await supabase
    .from('request_category_job_titles')
    .insert(jobTitleIds.map((jobTitleId) => ({ category_id: categoryId, job_title_id: jobTitleId })))
  if (ins.error) throw ins.error
}

export async function setRequestCategoryActive(id: string, active: boolean): Promise<void> {
  const { data, error } = await supabase.from('request_categories').update({ active }).eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('request_category_active_update_not_applied')
}

export async function updateRequestCategoryTranslations(id: string, name_i18n: Record<string, string>): Promise<void> {
  const { error } = await supabase.from('request_categories').update({ name_i18n }).eq('id', id)
  if (error) throw error
}

// `name` isn't necessarily Italian -- it's just whatever text the category
// was created with -- but it's the one language name_i18n never carries an
// entry for (see NameTranslationsForm), so correcting it has to go through
// this separate column update instead of updateRequestCategoryTranslations.
export async function updateRequestCategoryName(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('request_categories').update({ name }).eq('id', id)
  if (error) throw error
}

export async function updateRequestCategoryIcon(id: string, icon: string): Promise<void> {
  const { error } = await supabase.from('request_categories').update({ icon }).eq('id', id)
  if (error) throw error
}

export async function updateRequestTypeTranslations(
  id: string,
  translations: { name_i18n: Record<string, string>; description_i18n: Record<string, string> },
): Promise<void> {
  const { error } = await supabase.from('request_types').update(translations).eq('id', id)
  if (error) throw error
}

// Same reasoning as updateRequestCategoryName: name/description are the one
// "language" name_i18n/description_i18n never cover.
export async function updateRequestTypeName(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('request_types').update({ name }).eq('id', id)
  if (error) throw error
}

export async function updateRequestTypeDescription(id: string, description: string): Promise<void> {
  const { error } = await supabase.from('request_types').update({ description }).eq('id', id)
  if (error) throw error
}

export async function updateRequestType(input: {
  id: string
  categoryId: string
  name: string
  description: string | null
  allowsQuantity: boolean
  availableQuantity: number | null
  housekeepingInventoryItemId: string | null
}): Promise<void> {
  const { data, error } = await supabase
    .from('request_types')
    .update({
      category_id: input.categoryId,
      name: input.name,
      description: input.description,
      allows_quantity: input.allowsQuantity,
      available_quantity: input.availableQuantity,
      housekeeping_inventory_item_id: input.housekeepingInventoryItemId,
    })
    .eq('id', input.id)
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('request_type_update_not_applied')
}

export async function createRequestType(input: {
  categoryId: string
  name: string
  description: string | null
  allowsQuantity: boolean
  availableQuantity: number | null
}): Promise<void> {
  const { error } = await supabase.from('request_types').insert({
    category_id: input.categoryId,
    name: input.name,
    description: input.description,
    allows_quantity: input.allowsQuantity,
    available_quantity: input.availableQuantity,
  })
  if (error) throw error
}

export async function setRequestTypeActive(id: string, active: boolean): Promise<void> {
  const { data, error } = await supabase.from('request_types').update({ active }).eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('request_type_active_update_not_applied')
}

// guest_requests.request_type_id has a plain foreign key with no ON DELETE
// clause, so Postgres rejects (23503) deleting an item any request -- current
// or historical -- still references. Same guardrail as deleteRoom: an item
// with usage history should be deactivated, not deleted.
export async function deleteRequestType(id: string): Promise<void> {
  const { data, error } = await supabase.from('request_types').delete().eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('request_type_delete_not_applied')
}

// Undo for deleteRequestType -- re-inserts the exact row (same id).
export async function restoreRequestType(type: RequestTypeAdmin): Promise<void> {
  const { error } = await supabase.from('request_types').insert(type)
  if (error) throw error
}

// request_types.category_id has the same plain foreign key -- deleting a
// category still holding any items (active or not) hits the same 23503.
export async function deleteRequestCategory(id: string): Promise<void> {
  const { data, error } = await supabase.from('request_categories').delete().eq('id', id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('request_category_delete_not_applied')
}

// Undo for deleteRequestCategory -- job_title_ids is derived (a separate
// join table, see listMenu), not a real column, so it's restored as its
// own step via setCategoryJobTitles rather than part of the row insert.
export async function restoreRequestCategory(category: RequestCategoryAdmin): Promise<void> {
  const { job_title_ids, ...row } = category
  const { error } = await supabase.from('request_categories').insert(row)
  if (error) throw error
  if (job_title_ids.length > 0) await setCategoryJobTitles(category.id, job_title_ids)
}

export interface DepartmentStat {
  // null groups requests whose category never had a department (the
  // now-standard shape for a category routed by mansioni instead) --
  // display it as "not set" rather than dropping those rows from the stats.
  department: Department | null
  count: number
  avgMinutes: number
}

export interface OperatorStat {
  staffId: string
  name: string
  count: number
  avgExecMinutes: number
}

export interface StatsSummary {
  overallCount: number
  overallAvgMinutes: number | null
  // "resolution time" (created -> completed) splits into two very
  // different things: how long a request sat waiting for someone to claim
  // it (created -> accepted, nobody's fault in particular — it's a
  // staffing/coverage question) versus how fast the person who claimed it
  // actually finished (accepted -> completed, an individual execution-speed
  // question). Rows with no accepted_at (e.g. completed via a path that
  // skipped claiming) are excluded from these two and from byOperator, but
  // still count toward overallCount/overallAvgMinutes.
  overallAvgWaitMinutes: number | null
  overallAvgExecMinutes: number | null
  byDepartment: DepartmentStat[]
  byOperator: OperatorStat[]
}

// Computed client-side over every completed row in range — small enough at
// hotel scale that a dedicated aggregate query/materialized view isn't
// worth the added moving part yet. `range`, when given, scopes to rows
// completed within it (omit for the previous, all-time behavior) -- without
// it, a hotel running a while blends its entire history into one average,
// hiding anything seasonal or any change in how the team works.
export async function fetchCompletionStats(hotelId: string, range?: { from: string; to: string }): Promise<StatsSummary> {
  let query = supabase
    .from('guest_requests')
    .select('assigned_department, created_at, accepted_at, completed_at, accepted_by, accepted_by_staff:staff_profiles!accepted_by(name, role)')
    .eq(...hotelFilter(hotelId))
    .eq('status', 'completed')
    .not('completed_at', 'is', null)
  if (range) query = query.gte('completed_at', range.from).lte('completed_at', range.to)
  const { data, error } = await query
  if (error) throw error
  const rows = (data ?? []) as unknown as {
    assigned_department: Department | null
    created_at: string
    accepted_at: string | null
    completed_at: string
    accepted_by: string | null
    accepted_by_staff: { name: string; role: StaffRole } | null
  }[]
  if (rows.length === 0) {
    return { overallCount: 0, overallAvgMinutes: null, overallAvgWaitMinutes: null, overallAvgExecMinutes: null, byDepartment: [], byOperator: [] }
  }

  const minutesBetween = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 60_000
  const totalMinutesFor = (r: (typeof rows)[number]) => minutesBetween(r.created_at, r.completed_at)
  const avg = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

  const overallAvgMinutes = avg(rows.map(totalMinutesFor))

  const withAcceptance = rows.filter((r): r is typeof r & { accepted_at: string } => r.accepted_at !== null)
  const overallAvgWaitMinutes = withAcceptance.length > 0 ? avg(withAcceptance.map((r) => minutesBetween(r.created_at, r.accepted_at))) : null
  const overallAvgExecMinutes = withAcceptance.length > 0 ? avg(withAcceptance.map((r) => minutesBetween(r.accepted_at, r.completed_at))) : null

  const byDeptGroups = new Map<Department | null, number[]>()
  for (const r of rows) {
    const list = byDeptGroups.get(r.assigned_department) ?? []
    list.push(totalMinutesFor(r))
    byDeptGroups.set(r.assigned_department, list)
  }
  const byDepartment = Array.from(byDeptGroups.entries())
    .map(([department, minutes]) => ({ department, count: minutes.length, avgMinutes: avg(minutes) }))
    .sort((a, b) => b.avgMinutes - a.avgMinutes)

  const byOperatorGroups = new Map<string, { name: string; minutes: number[] }>()
  for (const r of withAcceptance) {
    // Admin Master never belongs in a per-operator breakdown -- it's a
    // platform-level account, not staff of this hotel.
    if (!r.accepted_by || r.accepted_by_staff?.role === 'master') continue
    const entry = byOperatorGroups.get(r.accepted_by) ?? { name: r.accepted_by_staff?.name ?? '—', minutes: [] }
    entry.minutes.push(minutesBetween(r.accepted_at, r.completed_at))
    byOperatorGroups.set(r.accepted_by, entry)
  }
  const byOperator = Array.from(byOperatorGroups.entries())
    .map(([staffId, { name, minutes }]) => ({ staffId, name, count: minutes.length, avgExecMinutes: avg(minutes) }))
    .sort((a, b) => a.avgExecMinutes - b.avgExecMinutes)

  return { overallCount: rows.length, overallAvgMinutes, overallAvgWaitMinutes, overallAvgExecMinutes, byDepartment, byOperator }
}

export interface ItemAvailability {
  requestTypeId: string
  name: string
  name_i18n: Record<string, string>
  categoryName: string
  categoryName_i18n: Record<string, string>
  totalQuantity: number
  activeCount: number
  remaining: number
  rooms: string[]
}

// "Remaining" for a trackable item (available_quantity set) = the total
// minus whatever is either still an open request (reserved but not yet
// delivered) or delivered-and-completed but not yet marked returned (see
// 0016_item_return_tracking.sql — returned_at is set explicitly by staff,
// or automatically when the guest's stay ends).
export async function fetchItemAvailability(hotelId: string): Promise<ItemAvailability[]> {
  const query = supabase
    .from('request_types')
    .select('id, name, name_i18n, available_quantity, request_categories!inner(name, name_i18n, hotel_id)')
    .not('available_quantity', 'is', null)
    .eq('active', true)
  const { data: types, error: typesError } = await query.eq(...hotelFilter(hotelId, 'request_categories.hotel_id'))
  if (typesError) throw typesError
  const typeList = (types ?? []) as unknown as {
    id: string
    name: string
    name_i18n: Record<string, string>
    available_quantity: number
    request_categories: { name: string; name_i18n: Record<string, string> } | null
  }[]
  if (typeList.length === 0) return []

  const ids = typeList.map((t) => t.id)
  const { data: active, error: activeError } = await supabase
    .from('guest_requests')
    .select('request_type_id, room_number')
    .eq(...hotelFilter(hotelId))
    .in('request_type_id', ids)
    .or('status.in.(requested,in_progress),and(status.eq.completed,returned_at.is.null)')
  if (activeError) throw activeError

  const byType = new Map<string, string[]>()
  for (const r of active ?? []) {
    const list = byType.get(r.request_type_id) ?? []
    list.push(r.room_number)
    byType.set(r.request_type_id, list)
  }

  return typeList.map((t) => {
    const rooms = byType.get(t.id) ?? []
    return {
      requestTypeId: t.id,
      name: t.name,
      name_i18n: t.name_i18n,
      categoryName: t.request_categories?.name ?? '',
      categoryName_i18n: t.request_categories?.name_i18n ?? {},
      totalQuantity: t.available_quantity,
      activeCount: rooms.length,
      remaining: Math.max(0, t.available_quantity - rooms.length),
      rooms,
    }
  })
}

export type PmsMode = 'manual' | 'opera'

export interface PmsIntegrationStatus {
  hotel_id: string
  mode: PmsMode
  ohip_hotel_code: string | null
  ohip_enterprise_id: string | null
  ohip_gateway_url: string | null
  has_credentials: boolean
  last_sync_at: string | null
  last_sync_status: 'success' | 'error' | null
  last_sync_error: string | null
}

export async function getPmsIntegrationStatus(hotelId?: string): Promise<PmsIntegrationStatus> {
  const { data, error } = await supabase.rpc('get_pms_integration_status', { p_hotel_id: hotelId ?? null })
  if (error) throw error
  const row = data?.[0]
  if (!row) throw new Error('missing_status')
  return row as PmsIntegrationStatus
}

export async function savePmsIntegration(input: {
  hotelId?: string
  mode: PmsMode
  ohipHotelCode: string
  ohipEnterpriseId: string
  ohipGatewayUrl: string
  ohipClientId: string | null
  ohipClientSecret: string | null
  ohipAppKey: string | null
}): Promise<void> {
  const { error } = await supabase.rpc('save_pms_integration', {
    p_hotel_id: input.hotelId ?? null,
    p_mode: input.mode,
    p_ohip_hotel_code: input.ohipHotelCode || null,
    p_ohip_enterprise_id: input.ohipEnterpriseId || null,
    p_ohip_gateway_url: input.ohipGatewayUrl || null,
    p_ohip_client_id: input.ohipClientId || null,
    p_ohip_client_secret: input.ohipClientSecret || null,
    p_ohip_app_key: input.ohipAppKey || null,
  })
  if (error) throw error
}

export interface PmsSyncResult {
  ok: boolean
  created?: number
  updated?: number
  error?: string
}

export async function triggerPmsSync(hotelId?: string): Promise<PmsSyncResult> {
  const { data, error } = await supabase.functions.invoke('sync-pms-stays', { body: { hotelId } })
  if (error) throw error
  return data as PmsSyncResult
}
