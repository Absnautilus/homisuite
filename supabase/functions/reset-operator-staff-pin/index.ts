import { createClient } from 'npm:@supabase/supabase-js@2.116.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type ResetBody = {
  staffProfileId?: unknown
  newPin?: unknown
}

// The operatore (staff.homisuite.com) counterpart to
// reset-team-member-password: that one reads `memberships` and accepts any
// 8-72 char password, but an operatore account lives in staff_profiles
// only and its login screen (apps/staff) only ever accepts a 6-digit PIN
// (same contract create-staff-account itself already enforces when
// creating one) -- reusing the membership function here would let an
// admin set a PIN the operatore could never actually type in.
Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization) return json({ error: 'missing_authorization' }, 401)

  try {
    const body = await request.json() as ResetBody
    const staffProfileId = readUuid(body.staffProfileId)
    const newPin = String(body.newPin ?? '')

    if (!staffProfileId || !/^\d{6}$/.test(newPin)) {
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

    const { data: staffProfile, error: staffProfileError } = await admin
      .from('staff_profiles')
      .select('auth_user_id, hotel_id, role')
      .eq('id', staffProfileId)
      .maybeSingle()
    if (staffProfileError || !staffProfile) return json({ error: 'staff_profile_not_found' }, 404)
    if (staffProfile.role !== 'operatore') return json({ error: 'not_an_operator_account' }, 400)

    const { data: canManage, error: permissionError } = await caller.rpc('core_staff_manage_allowed', {
      p_hotel_id: staffProfile.hotel_id,
    })
    if (permissionError || !canManage) return json({ error: 'forbidden' }, 403)

    const { error: updateError } = await admin.auth.admin.updateUserById(staffProfile.auth_user_id, { password: newPin })
    if (updateError) return json({ error: 'reset_failed' }, 400)

    return json({ ok: true }, 200)
  } catch (error) {
    console.error('reset-operator-staff-pin failed', error)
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
