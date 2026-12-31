import { createClient } from 'npm:@supabase/supabase-js@2.116.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const PIN_EMAIL_DOMAIN = 'partner.local'

type CreateBody = {
  servicePartnerId?: unknown
  fullName?: unknown
  username?: unknown
  pin?: unknown
}

// The PIN-login counterpart to create-service-partner-user-credentials,
// for a collaboratore with no email (a driver, a line worker) -- same
// synthetic-email convention create-staff-account already uses for
// staff.homisuite's own operatore accounts (`${username}@<domain>`, the
// PIN as the password), just scoped to service_partner_users instead of
// staff_profiles. Authorization mirrors invite-service-partner-user
// exactly: hotel staff with the right module permission, OR the partner's
// own manager inviting straight into their own service_partner_id.
function permissionForPartnerKind(kind: string): string {
  if (kind === 'restaurant') return 'dining.manage'
  if (kind === 'experience_operator') return 'experiences.manage'
  if (kind === 'taxi_company') return 'transfers.manage'
  return 'dining.manage'
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase().replace(/\s+/g, '')
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization) return json({ error: 'missing_authorization' }, 401)

  try {
    const body = await request.json() as CreateBody
    const servicePartnerId = readUuid(body.servicePartnerId)
    const fullName = String(body.fullName ?? '').trim()
    const username = normalizeUsername(String(body.username ?? ''))
    const pin = String(body.pin ?? '')

    if (
      !servicePartnerId || fullName.length < 2 || fullName.length > 120 ||
      !/^[a-z0-9._-]{3,30}$/.test(username) || !/^\d{6}$/.test(pin)
    ) {
      return json({ error: 'invalid_input' }, 400)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: 'server_not_configured' }, 500)

    const caller = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    })
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: userData, error: userError } = await caller.auth.getUser()
    if (userError || !userData.user) return json({ error: 'invalid_session' }, 401)

    const { data: partner, error: partnerError } = await caller
      .from('service_partners')
      .select('id, kind')
      .eq('id', servicePartnerId)
      .maybeSingle()
    if (partnerError || !partner) return json({ error: 'partner_not_found' }, 404)

    const { data: canManageAsStaff } = await caller.rpc('has_permission_anywhere', {
      p_permission_slug: permissionForPartnerKind((partner as { kind: string }).kind),
    })
    let authorized = Boolean(canManageAsStaff)
    if (!authorized) {
      const { data: capability } = await caller.rpc('partner_capability', { p_partner: servicePartnerId })
      authorized = capability === 'manager'
    }
    if (!authorized) return json({ error: 'forbidden' }, 403)

    // Checked up front (service-role, bypasses RLS) so a taken username
    // never costs an orphaned auth user -- login_username is only ever
    // readable by the owning manager's own partner_team(), not by this
    // caller's session directly.
    const { data: existingUsername } = await admin
      .from('service_partner_users')
      .select('id')
      .eq('login_username', username)
      .maybeSingle()
    if (existingUsername) return json({ error: 'username_already_taken' }, 409)

    const email = `${username}@${PIN_EMAIL_DOMAIN}`
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email, password: pin, email_confirm: true, user_metadata: { full_name: fullName },
    })
    if (createErr || !created.user) {
      const duplicate = /already|registered|exists/i.test(createErr?.message ?? '')
      return json({ error: duplicate ? 'username_already_taken' : 'create_failed' }, duplicate ? 409 : 400)
    }

    const authUserId = created.user.id

    const { data: partnerUser, error: partnerUserError } = await caller
      .from('service_partner_users')
      .insert({ auth_user_id: authUserId, service_partner_id: servicePartnerId, full_name: fullName, login_username: username })
      .select('id')
      .single()

    if (partnerUserError || !partnerUser) {
      await admin.auth.admin.deleteUser(authUserId)
      const duplicate = /duplicate|unique/i.test(partnerUserError?.message ?? '')
      return json({ error: duplicate ? 'username_already_taken' : 'partner_user_creation_failed' }, duplicate ? 409 : 400)
    }

    return json({ partnerUserId: partnerUser.id }, 201)
  } catch (error) {
    console.error('create-service-partner-user-pin failed', error)
    return json({ error: 'unexpected_error' }, 500)
  }
})

function readUuid(value: unknown): string | null {
  const candidate = String(value ?? '').trim()
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate) ? candidate : null
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
