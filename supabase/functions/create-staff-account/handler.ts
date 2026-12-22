// Creates a staff account (auth user + staff_profiles row): an admin for a
// hotel or an operatore. Embedded properties must create *admin* identities
// through Hotsflow Team instead -- grant-housekeeping-access always inserts
// role: 'admin' with no login_username, by design (a Team member already
// has a real Hotsflow login and needs full internal visibility, not a
// PIN-scoped line-worker account). Team has no equivalent for 'operatore'
// at all, so that branch stays open regardless of embedded status -- an
// embedded hotel's line staff (housekeeping/reception/maintenance) would
// otherwise have no way to get a PIN login. This handler therefore depends
// on the shared Core RPC legacy_hotel_is_embedded(); the legacy Housekeeping
// backend is frozen and does not own that RPC. RPC errors are intentionally
// fail-closed.
//
// This is called from Team (apps/web), the single, module-agnostic place
// staff accounts are managed -- a Team caller is a Core profile and very
// often has no staff_profiles row of their own at all (that row only
// exists for someone bridged into the legacy Housekeeping/Room Request
// world via grant-housekeeping-access). So the caller's own hotelId isn't
// assumed to come from staff_profiles: a Team caller instead sends
// propertyId (the Core property they're already managing), resolved to a
// legacy hotelId via core_hotel_id_for_property() -- the same RPC
// apps/web's own housekeeping-ops module already uses for this exact
// mapping, permission-checked on its own terms (any of
// core.property.manage/core.staff.manage/core.rooms.read/core.stays.read).
// Resolving an id this way grants nothing by itself: core_staff_manage_
// allowed() below is what actually authorizes the write, and it still
// requires core.staff.manage specifically.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const OPERATOR_EMAIL_DOMAIN = 'staff.local'

// deno-lint-ignore no-explicit-any
type ClientFactory = (url: string, key: string, options?: Record<string, unknown>) => any

export interface CreateStaffAccountDependencies {
  createClient: ClientFactory
  getEnv(name: string): string | undefined
}

export function createCreateStaffAccountHandler({ createClient, getEnv }: CreateStaffAccountDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

    try {
      const authHeader = req.headers.get('Authorization')
      if (!authHeader) return json({ error: 'missing_authorization' }, 401)

      const supabaseUrl = requiredEnv(getEnv, 'SUPABASE_URL')
      const anonKey = requiredEnv(getEnv, 'SUPABASE_ANON_KEY')
      const serviceRoleKey = requiredEnv(getEnv, 'SUPABASE_SERVICE_ROLE_KEY')
      const callerClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      })

      const { data: { user } } = await callerClient.auth.getUser()
      if (!user) return json({ error: 'invalid_session' }, 401)

      // A query error here fails closed (403); a caller simply having no
      // staff_profiles row at all (a plain Team admin, never bridged into
      // the legacy world) is a normal, expected case now -- see this file's
      // header comment -- so it falls through to the propertyId path below
      // instead of being rejected here.
      const { data: caller, error: callerError } = await callerClient
        .from('staff_profiles')
        .select('id, hotel_id')
        .eq('auth_user_id', user.id)
        .maybeSingle()
      if (callerError) return json({ error: 'forbidden' }, 403)

      const { data: isOrgWide, error: orgWideError } = await callerClient.rpc('current_staff_is_master')
      if (orgWideError) return json({ error: 'forbidden' }, 403)

      const body = await req.json()
      const name = String(body.name ?? '').trim()
      const requestedRole = body.role === 'admin' ? 'admin' : 'operatore'
      const role: 'admin' | 'operatore' = isOrgWide ? requestedRole : 'operatore'

      let hotelId: string | null = null
      if (isOrgWide) {
        hotelId = String(body.hotelId ?? '') || null
      } else if (caller) {
        hotelId = caller.hotel_id
      } else if (body.propertyId) {
        const { data: mappedHotelId, error: mapError } = await callerClient.rpc('core_hotel_id_for_property', {
          p_property_id: String(body.propertyId),
        })
        if (mapError) return json({ error: 'forbidden' }, 403)
        hotelId = (mappedHotelId as string | null) ?? null
      }
      if (!name || !hotelId) return json({ error: 'invalid_input' }, 400)

      // This read-only Core check must happen before authorization and before
      // constructing any service-role client. A mapped hotel's *admin*
      // identities can only be managed by Hotsflow Team, even when the
      // caller has staff permission -- but Team has no PIN-login equivalent
      // for 'operatore', so that role stays creatable here regardless (see
      // this file's own header comment).
      if (role === 'admin') {
        const { data: embedded, error: embeddedError } = await callerClient.rpc('legacy_hotel_is_embedded', {
          p_hotel_id: hotelId,
        })
        if (embeddedError) return json({ error: 'forbidden' }, 403)
        if (embedded) return json({ error: 'hotel_managed_by_hotsflow_team' }, 409)
      }

      // core_staff_manage_allowed(), not guest_requests_staff_manage_allowed():
      // the latter also requires current_staff_active() -- the caller
      // having their own active staff_profiles row, a legacy-bridged-world
      // assumption this function no longer makes (see this file's own
      // header comment and core_staff_manage_allowed's own).
      const { data: allowed, error: allowedError } = await callerClient.rpc('core_staff_manage_allowed', {
        p_hotel_id: hotelId,
      })
      if (allowedError || !allowed) return json({ error: 'forbidden' }, 403)

      let email: string
      let password: string
      let department: string | null = null
      let loginUsername: string | null = null

      if (role === 'admin') {
        email = String(body.email ?? '').trim()
        password = String(body.password ?? '')
        if (!email || password.length < 8) return json({ error: 'invalid_input' }, 400)
      } else {
        department = String(body.department ?? '')
        const pin = String(body.pin ?? '')
        loginUsername = normalizeUsername(String(body.username ?? ''))
        if (!['housekeeping', 'reception', 'maintenance'].includes(department) || !loginUsername || !/^\d{6}$/.test(pin)) {
          return json({ error: 'invalid_input' }, 400)
        }
        email = `${loginUsername}@${OPERATOR_EMAIL_DOMAIN}`
        password = pin
      }

      const admin = createClient(supabaseUrl, serviceRoleKey)
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      })
      if (createError || !created.user) {
        return json({ error: createError?.message ?? 'create_user_failed' }, 400)
      }

      const { error: profileError } = await admin.from('staff_profiles').insert({
        hotel_id: hotelId,
        auth_user_id: created.user.id,
        name,
        role,
        department,
        login_username: loginUsername,
      })
      if (profileError) {
        await admin.auth.admin.deleteUser(created.user.id)
        return json({ error: profileError.message }, 400)
      }

      return json({ ok: true }, 200)
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'unknown_error' }, 500)
    }
  }
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase().replace(/\s+/g, '')
}

function requiredEnv(getEnv: CreateStaffAccountDependencies['getEnv'], name: string): string {
  const value = getEnv(name)
  if (!value) throw new Error(`missing_${name.toLowerCase()}`)
  return value
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
