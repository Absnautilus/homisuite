import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import Stripe from 'npm:stripe@17.4.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type Body = {
  module?: unknown
  id?: unknown
}

const MODULES = new Set(['experiences', 'specials'])

// The Experiences/Specials counterpart to create-transfer-payment-session,
// generalized over the two modules in one function instead of two copies
// -- same dispatcher shape partner_set_item_payment/record_item_online_payment
// already use. Called from the guest app's own authenticated "le mie
// prenotazioni"/"i miei ordini" views (never a public anonymous link the
// way Transfer's tracking page is), but the session itself still only
// needs the booking id: knowing it is not a meaningful capability to
// withhold (at most someone could trigger a Checkout Session for someone
// else's booking, which still only pays the right destination account).
Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  try {
    const body = (await request.json()) as Body
    const module_ = typeof body.module === 'string' && MODULES.has(body.module) ? body.module : null
    const id = readUuid(body.id)
    if (!module_ || !id) return json({ error: 'invalid_input' }, 400)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) return json({ error: 'server_not_configured' }, 500)
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })

    const booking = module_ === 'experiences' ? await loadExperience(admin, id) : await loadSpecial(admin, id)
    if (!booking) return json({ error: 'item_not_found' }, 404)
    if (booking.paymentStatus === 'paid') return json({ error: 'already_paid' }, 409)
    if (!Number.isFinite(booking.price) || booking.price <= 0) return json({ error: 'no_price' }, 400)
    if (!booking.partnerId) return json({ error: 'no_partner' }, 400)

    const { data: company, error: companyError } = await admin
      .from('service_partners')
      .select('payment_mode, stripe_connect_account_id, stripe_connect_charges_enabled, external_payment_link_url')
      .eq('id', booking.partnerId)
      .maybeSingle()
    if (companyError || !company) return json({ error: 'partner_not_found' }, 404)

    const paymentMode = (company as { payment_mode: string }).payment_mode
    const table = module_ === 'experiences' ? 'experience_reservation_requests' : 'special_orders'

    if (paymentMode === 'external_link') {
      const url = (company as { external_payment_link_url: string | null }).external_payment_link_url
      if (!url) return json({ error: 'no_payment_link_configured' }, 400)
      if (booking.paymentLinkUrl !== url) {
        await admin.from(table).update({ payment_link_url: url }).eq('id', id)
      }
      return json({ url, mode: 'external_link' }, 200)
    }

    if (
      paymentMode !== 'stripe_connect' ||
      !(company as { stripe_connect_charges_enabled: boolean }).stripe_connect_charges_enabled ||
      !(company as { stripe_connect_account_id: string | null }).stripe_connect_account_id
    ) {
      return json({ error: 'online_payment_not_available' }, 400)
    }

    const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY')
    if (!stripeSecretKey) return json({ error: 'stripe_not_configured' }, 500)
    const stripe = new Stripe(stripeSecretKey, { apiVersion: '2024-11-20.acacia' })

    const commissionRpc = module_ === 'experiences' ? 'compute_experience_commission' : 'compute_special_commission'
    const commissionParam = module_ === 'experiences' ? { p_reservation_id: id } : { p_order_id: id }
    const { data: commission } = await admin.rpc(commissionRpc, commissionParam)
    const amountCents = Math.round(booking.price * 100)
    const commissionCents = Math.min(Math.round(Number(commission ?? 0) * 100), amountCents)

    const origin = request.headers.get('Origin') ?? 'https://guest.homisuite.com'
    const label = module_ === 'experiences' ? 'Esperienza' : 'Prodotto'

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [
        {
          price_data: {
            currency: 'eur',
            unit_amount: amountCents,
            product_data: { name: `${label}${booking.guestName ? ` \u2014 ${booking.guestName}` : ''}` },
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        application_fee_amount: commissionCents,
        transfer_data: { destination: (company as { stripe_connect_account_id: string }).stripe_connect_account_id },
      },
      success_url: `${origin}/?pagamento=ok`,
      cancel_url: `${origin}/?pagamento=annullato`,
    })

    const { error: saveError } = await admin
      .from(table)
      .update({
        payment_link_url: session.url,
        online_payment_provider: 'stripe',
        online_payment_reference: session.id,
        online_payment_status: 'pending',
      })
      .eq('id', id)
    if (saveError) console.error('create-item-payment-session: failed to save session reference', saveError)

    return json({ url: session.url, mode: 'stripe_connect' }, 200)
  } catch (error) {
    console.error('create-item-payment-session failed', error)
    return json({ error: 'unexpected_error' }, 500)
  }
})

interface Booking {
  price: number
  paymentStatus: string
  paymentLinkUrl: string | null
  partnerId: string | null
  guestName: string | null
}

async function loadExperience(admin: ReturnType<typeof createClient>, id: string): Promise<Booking | null> {
  const { data, error } = await admin
    .from('experience_reservation_requests')
    .select('unit_price, party_size, discount_amount, surcharge_amount, accepted_quote, payment_status, payment_link_url, guest_name, experience_id, experiences(partner_id)')
    .eq('id', id)
    .maybeSingle()
  if (error || !data) return null
  const row = data as unknown as {
    unit_price: number | null
    party_size: number | null
    discount_amount: number | null
    surcharge_amount: number | null
    accepted_quote: { tier?: { mode?: string } } | null
    payment_status: string
    payment_link_url: string | null
    guest_name: string | null
    experiences: { partner_id: string | null } | null
  }
  const mode = row.accepted_quote?.tier?.mode
  const multiplier = mode === 'group' ? 1 : (row.party_size ?? 1)
  const price = (row.unit_price ?? 0) * multiplier - (row.discount_amount ?? 0) + (row.surcharge_amount ?? 0)
  return {
    price,
    paymentStatus: row.payment_status,
    paymentLinkUrl: row.payment_link_url,
    partnerId: row.experiences?.partner_id ?? null,
    guestName: row.guest_name,
  }
}

async function loadSpecial(admin: ReturnType<typeof createClient>, id: string): Promise<Booking | null> {
  const { data, error } = await admin
    .from('special_orders')
    .select('unit_price, quantity, discount_amount, surcharge_amount, payment_status, payment_link_url, guest_name, special_id, specials(partner_id)')
    .eq('id', id)
    .maybeSingle()
  if (error || !data) return null
  const row = data as unknown as {
    unit_price: number | null
    quantity: number | null
    discount_amount: number | null
    surcharge_amount: number | null
    payment_status: string
    payment_link_url: string | null
    guest_name: string | null
    specials: { partner_id: string | null } | null
  }
  const price = (row.unit_price ?? 0) * (row.quantity ?? 1) - (row.discount_amount ?? 0) + (row.surcharge_amount ?? 0)
  return {
    price,
    paymentStatus: row.payment_status,
    paymentLinkUrl: row.payment_link_url,
    partnerId: row.specials?.partner_id ?? null,
    guestName: row.guest_name,
  }
}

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
