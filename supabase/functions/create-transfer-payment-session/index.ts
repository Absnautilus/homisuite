import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import Stripe from 'npm:stripe@17.4.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type Body = {
  transferId?: unknown
}

// Called anonymously from guest.homisuite's public tracking page ("Paga
// ora"). Branches on the taxi company's own payment_mode:
//  - external_link: no Stripe call at all -- just hands back (and
//    snapshots onto transfers.payment_link_url) the company's own link.
//    Homisuite never touches this money.
//  - stripe_connect: a destination charge -- ONE Checkout Session with
//    application_fee_amount + transfer_data.destination, so Stripe splits
//    the payout itself at the moment the guest pays. The commission comes
//    from compute_transfer_commission (same formula partner_statement()
//    already uses), never recomputed here.
// cash_only (or a company not yet ready) refuses with a clear code so the
// guest UI can hide "Paga ora" instead of offering a dead end.
Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  try {
    const body = (await request.json()) as Body
    const transferId = readUuid(body.transferId)
    if (!transferId) return json({ error: 'invalid_input' }, 400)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) return json({ error: 'server_not_configured' }, 500)

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })

    const { data: transfer, error: transferError } = await admin
      .from('transfers')
      .select('id, price, payment_status, payment_link_url, guest_first_name, guest_last_name, taxi_company_id')
      .eq('id', transferId)
      .maybeSingle()
    if (transferError || !transfer) return json({ error: 'transfer_not_found' }, 404)
    if ((transfer as { payment_status: string }).payment_status === 'paid') return json({ error: 'already_paid' }, 409)

    const price = Number((transfer as { price: number | null }).price)
    if (!Number.isFinite(price) || price <= 0) return json({ error: 'no_price' }, 400)

    const taxiCompanyId = (transfer as { taxi_company_id: string | null }).taxi_company_id
    if (!taxiCompanyId) return json({ error: 'no_taxi_company' }, 400)

    const { data: company, error: companyError } = await admin
      .from('service_partners')
      .select('payment_mode, stripe_connect_account_id, stripe_connect_charges_enabled, external_payment_link_url')
      .eq('id', taxiCompanyId)
      .maybeSingle()
    if (companyError || !company) return json({ error: 'taxi_company_not_found' }, 404)

    const paymentMode = (company as { payment_mode: string }).payment_mode

    if (paymentMode === 'external_link') {
      const url = (company as { external_payment_link_url: string | null }).external_payment_link_url
      if (!url) return json({ error: 'no_payment_link_configured' }, 400)
      if ((transfer as { payment_link_url: string | null }).payment_link_url !== url) {
        await admin.from('transfers').update({ payment_link_url: url }).eq('id', transferId)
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

    const { data: commission } = await admin.rpc('compute_transfer_commission', { p_transfer_id: transferId })
    const amountCents = Math.round(price * 100)
    const commissionCents = Math.min(Math.round(Number(commission ?? 0) * 100), amountCents)

    const guestName = `${(transfer as { guest_first_name: string }).guest_first_name} ${(transfer as { guest_last_name: string }).guest_last_name}`.trim()
    const origin = request.headers.get('Origin') ?? 'https://guest.homisuite.com'

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [
        {
          price_data: {
            currency: 'eur',
            unit_amount: amountCents,
            product_data: { name: `Trasferimento${guestName ? ` \u2014 ${guestName}` : ''}` },
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        application_fee_amount: commissionCents,
        transfer_data: { destination: (company as { stripe_connect_account_id: string }).stripe_connect_account_id },
      },
      success_url: `${origin}/trasferimento/${transferId}?pagamento=ok`,
      cancel_url: `${origin}/trasferimento/${transferId}?pagamento=annullato`,
    })

    const { error: saveError } = await admin
      .from('transfers')
      .update({
        payment_link_url: session.url,
        online_payment_provider: 'stripe',
        online_payment_reference: session.id,
        online_payment_status: 'pending',
      })
      .eq('id', transferId)
    if (saveError) console.error('create-transfer-payment-session: failed to save session reference', saveError)

    return json({ url: session.url, mode: 'stripe_connect' }, 200)
  } catch (error) {
    console.error('create-transfer-payment-session failed', error)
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
