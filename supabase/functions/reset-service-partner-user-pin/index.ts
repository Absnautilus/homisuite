import { createClient } from 'npm:@supabase/supabase-js@2.116.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type ResetBody = {
  memberId?: unknown
  newPin?: unknown
}

// The service_partner_users counterpart to reset-operator-staff-pin: a
// manager resets the PIN of one of their own collaboratori's PIN-login
// accounts (login_username is set). Scoped to PIN accounts only --
// resetting an email-invited member's password isn't exposed here, and
// isn't asked for.
Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization) return json({ error: 'missing_authorization' }, 401)

  try {
    const body = await request.json() as ResetBody
    const memberId = readUuid(body.memberId)
    const newPin = String(body.newPin ?? '')
    if (!memberId || !/^\d{6}$/.test(newPin)) return json({ error: 'invalid_input' }, 400)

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

    const { data: member, error: memberError } = await admin
      .from('service_partner_users')
      .select('auth_user_id, service_partner_id, login_username')
      .eq('id', memberId)
      .maybeSingle()
    if (memberError || !member) return json({ error: 'member_not_found' }, 404)
    if (!member.login_username) return json({ error: 'not_a_pin_account' }, 400)

    const { data: capability, error: capabilityError } = await caller.rpc('partner_capability', {
      p_partner: member.service_partner_id,
    })
    if (capabilityError || capability !== 'manager') return json({ error: 'forbidden' }, 403)

    const { error: updateError } = await admin.auth.admin.updateUserById(member.auth_user_id, { password: newPin })
    if (updateError) return json({ error: 'reset_failed' }, 400)

    return json({ ok: true }, 200)
  } catch (error) {
    console.error('reset-service-partner-user-pin failed', error)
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
