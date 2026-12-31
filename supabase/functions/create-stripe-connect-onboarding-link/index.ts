import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import Stripe from 'npm:stripe@17.4.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type Body = {
  servicePartnerId?: unknown
}

// Lets a partner's own manager connect (or resume connecting) their
// Stripe Connect Express account, from partner.homisuite's Impostazioni
// screen -- any partner kind (taxi company, experience operator,
// restaurant...), payment_mode/Stripe Connect being generic on
// service_partners. Mirrors create-service-partner-user-credentials' own dual-client
// shape: `caller` (anon key + forwarded Authorization) only to confirm who
// is asking and that they manage this exact service_partner_id, `admin`
// (service role) for the privileged read/write service_partners itself has
// no RLS policy letting a partner account touch directly.
//
// stripe_connect_account_id is created at most once -- a manager calling
// this again (interrupted onboarding, "riprendi") just gets a fresh
// Account Link for the SAME account, never a second one.
Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization) return json({ error: 'missing_authorization' }, 401)

  try {
    const body = (await request.json()) as Body
    const servicePartnerId = readUuid(body.servicePartnerId)
    if (!servicePartnerId) return json({ error: 'invalid_input' }, 400)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: 'server_not_configured' }, 500)

    const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY')
    if (!stripeSecretKey) return json({ error: 'stripe_not_configured' }, 500)

    const caller = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    })
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: userData, error: userError } = await caller.auth.getUser()
    if (userError || !userData.user) return json({ error: 'invalid_session' }, 401)

    const { data: capability, error: capabilityError } = await caller.rpc('partner_capability', { p_partner: servicePartnerId })
    if (capabilityError || capability !== 'manager') return json({ error: 'forbidden' }, 403)

    const { data: partner, error: partnerError } = await admin
      .from('service_partners')
      .select('id, name, stripe_connect_account_id')
      .eq('id', servicePartnerId)
      .maybeSingle()
    if (partnerError || !partner) {
      return json({ error: 'partner_not_found' }, 404)
    }

    const stripe = new Stripe(stripeSecretKey, { apiVersion: '2024-11-20.acacia' })

    let accountId = (partner as { stripe_connect_account_id: string | null }).stripe_connect_account_id
    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        country: 'IT',
        business_profile: { name: (partner as { name: string }).name },
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      })
      accountId = account.id
      const { error: saveError } = await admin
        .from('service_partners')
        .update({ stripe_connect_account_id: accountId })
        .eq('id', servicePartnerId)
      if (saveError) {
        console.error('create-stripe-connect-onboarding-link: failed to save account id', saveError)
        return json({ error: 'account_save_failed' }, 500)
      }
    }

    const origin = request.headers.get('Origin') ?? 'https://partner.homisuite.com'
    const accountLink = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${origin}/?tab=impostazioni&stripe=refresh`,
      return_url: `${origin}/?tab=impostazioni&stripe=return`,
      type: 'account_onboarding',
    })

    return json({ url: accountLink.url }, 200)
  } catch (error) {
    console.error('create-stripe-connect-onboarding-link failed', error)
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
