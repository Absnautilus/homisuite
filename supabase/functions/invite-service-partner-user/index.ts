import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import { escapeHtml, sendTransactionalEmail } from '../_shared/resendEmail.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type InviteBody = {
  servicePartnerId?: unknown
  fullName?: unknown
  email?: unknown
}

// Mirrors invite-team-member exactly (same caller/admin split, same
// invite-then-rollback shape), scoped to service_partner_users instead of
// profiles/memberships: a staff member invites a real person at a linked
// business to log into apps/partner. No role/job title to assign (the
// partner side has no Core role model at all, see the service_partner_users
// migration) -- just a name, an email, and which service_partner they're
// joining.
//
// Which permission the caller needs depends on the partner's own kind
// (service_partners has been cross-module infrastructure since Fase 3,
// not dining-only) -- this used to hardcode dining.manage, which silently
// blocked an experiences/transfers-only staff member from inviting their
// own partner's users even though service_partners_manage's RLS already
// covers them.
//
// Two different callers can reach this now: hotel staff (unchanged, the
// permission check below) AND, since
// 20261224170000_partner_self_service_invite.sql, the partner's own
// manager inviting a teammate (a driver, say) straight from apps/partner --
// checked second, only once the staff check fails, since it's the rarer
// path. Either way the insert further down still runs as the caller, so
// it's that migration's new RLS policy (not this check) that is the real
// authority over who can actually create the row; this is only the early,
// friendlier rejection plus "don't even try generateLink for a forbidden
// caller".
function permissionForPartnerKind(kind: string): string {
  if (kind === 'restaurant') return 'dining.manage'
  if (kind === 'experience_operator') return 'experiences.manage'
  if (kind === 'taxi_company') return 'transfers.manage'
  return 'dining.manage'
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization) return json({ error: 'missing_authorization' }, 401)

  try {
    const body = await request.json() as InviteBody
    const servicePartnerId = readUuid(body.servicePartnerId)
    const fullName = String(body.fullName ?? '').trim()
    const email = String(body.email ?? '').trim().toLowerCase()

    if (!servicePartnerId || fullName.length < 2 || fullName.length > 120 || !isEmail(email)) {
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

    // PARTNER_APP_URL is a secret set once apps/partner has a real domain --
    // left unset, the invite still works, it just lands on whatever "Site
    // URL" the Supabase project has configured (apps/web's, today).
    const partnerAppUrl = Deno.env.get('PARTNER_APP_URL')

    // generateLink (type 'invite') does the exact same thing
    // inviteUserByEmail did -- creates the auth user, returns a one-time
    // link -- but, unlike inviteUserByEmail, never sends an email itself.
    // Supabase's own built-in mailer has a very low send quota (meant for
    // local development), which is what made this flow fail generically
    // once that quota was hit; sending the email ourselves via Resend below
    // is the fix.
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: 'invite',
      email,
      options: {
        data: { full_name: fullName },
        ...(partnerAppUrl ? { redirectTo: `${partnerAppUrl}/reimposta-password` } : {}),
      },
    })
    if (linkError || !linkData.user || !linkData.properties?.action_link) {
      const duplicate = /already|registered|exists/i.test(linkError?.message ?? '')
      return json({ error: duplicate ? 'account_already_exists' : 'invite_failed' }, duplicate ? 409 : 400)
    }

    const authUserId = linkData.user.id

    const emailFrom = Deno.env.get('EMAIL_FROM')
    if (!emailFrom) {
      await admin.auth.admin.deleteUser(authUserId)
      return json({ error: 'server_not_configured' }, 500)
    }

    try {
      const message = buildInviteEmail(fullName, linkData.properties.action_link)
      await sendTransactionalEmail({ from: emailFrom, to: email, subject: message.subject, text: message.text, html: message.html })
    } catch (emailError) {
      console.error('invite-service-partner-user: email send failed', emailError instanceof Error ? emailError.message : emailError)
      await admin.auth.admin.deleteUser(authUserId)
      return json({ error: 'invite_failed' }, 400)
    }

    const { data: partnerUser, error: partnerUserError } = await caller
      .from('service_partner_users')
      .insert({ auth_user_id: authUserId, service_partner_id: servicePartnerId, full_name: fullName })
      .select('id')
      .single()

    if (partnerUserError || !partnerUser) {
      console.error('invite-service-partner-user: partner user creation failed', partnerUserError)
      await admin.auth.admin.deleteUser(authUserId)
      return json({ error: 'partner_user_creation_failed' }, 400)
    }

    return json({ partnerUserId: partnerUser.id }, 201)
  } catch (error) {
    console.error('invite-service-partner-user failed', error)
    return json({ error: 'unexpected_error' }, 500)
  }
})

function readUuid(value: unknown): string | null {
  const candidate = String(value ?? '').trim()
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate) ? candidate : null
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254
}

function buildInviteEmail(fullName: string, actionLink: string): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(fullName)
  const subject = 'Sei stato invitato su Homisuite Partner'
  const text = [
    `Ciao ${fullName},`,
    '',
    'sei stato invitato ad accedere a Homisuite Partner per gestire le prenotazioni della tua attività.',
    '',
    'Imposta la tua password da questo link:',
    actionLink,
    '',
    'Se non ti aspettavi questo invito, puoi ignorare questa email.',
  ].join('\n')
  const html = [
    `<p>Ciao ${safeName},</p>`,
    '<p>sei stato invitato ad accedere a <strong>Homisuite Partner</strong> per gestire le prenotazioni della tua attività.</p>',
    `<p><a href="${actionLink}">Imposta la tua password</a></p>`,
    '<p>Se non ti aspettavi questo invito, puoi ignorare questa email.</p>',
  ].join('\n')
  return { subject, text, html }
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
