import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import Stripe from 'npm:stripe@17.4.0'

// Stripe's own webhook, never a browser: no CORS headers needed, and
// verify_jwt is off for this function (set at deploy) -- Stripe sends no
// Supabase JWT at all. The ONLY authenticity check is the signature below;
// every handler runs with the service role, so getting that check right is
// everything here.
Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const signature = request.headers.get('Stripe-Signature')
  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!signature || !webhookSecret || !stripeSecretKey || !supabaseUrl || !serviceRoleKey) {
    return json({ error: 'server_not_configured' }, 500)
  }

  const stripe = new Stripe(stripeSecretKey, { apiVersion: '2024-11-20.acacia' })
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // Signature verification needs the exact raw bytes Stripe signed --
  // read as text first, never JSON.parse(request) before this.
  const rawBody = await request.text()
  let event: Stripe.Event
  try {
    event = await stripe.webhooks.constructEventAsync(rawBody, signature, webhookSecret)
  } catch (error) {
    console.error('stripe-webhook: signature verification failed', error)
    return json({ error: 'invalid_signature' }, 400)
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session
        if (session.payment_status === 'paid') {
          await recordPayment(admin, session.id, 'succeeded')
        }
        break
      }
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object as Stripe.Checkout.Session
        await recordPayment(admin, session.id, 'failed')
        break
      }
      case 'account.updated': {
        const account = event.data.object as Stripe.Account
        const { error } = await admin
          .from('service_partners')
          .update({
            stripe_connect_charges_enabled: Boolean(account.charges_enabled),
            stripe_connect_payouts_enabled: Boolean(account.payouts_enabled),
            stripe_connect_details_submitted: Boolean(account.details_submitted),
          })
          .eq('stripe_connect_account_id', account.id)
        if (error) console.error('stripe-webhook: failed to sync account status', account.id, error)
        break
      }
      default:
        // Every other event type is ignored on purpose: Stripe sends
        // whatever the platform account is subscribed to, and only the
        // handful above drive transfers/service_partners.
        break
    }
    return json({ received: true }, 200)
  } catch (error) {
    console.error('stripe-webhook: handler failed', event.type, error)
    // 500 makes Stripe retry -- record_transfer_online_payment is safe to
    // retry (it just re-sets the same values on the same transfer row).
    return json({ error: 'handler_failed' }, 500)
  }
})

// A Checkout Session id is unique across the whole Stripe account
// regardless of which module created it, so there is no ambiguity in
// trying each table in turn -- cheaper than threading session metadata
// through three different creation paths for a lookup this rare (once per
// payment, not per webhook retry on the same one).
async function recordPayment(
  admin: ReturnType<typeof createClient>,
  sessionId: string,
  status: 'succeeded' | 'failed',
): Promise<void> {
  const { data: transfer } = await admin
    .from('transfers')
    .select('id')
    .eq('online_payment_provider', 'stripe')
    .eq('online_payment_reference', sessionId)
    .maybeSingle()
  if (transfer) {
    const { error } = await admin.rpc('record_transfer_online_payment', {
      p_transfer_id: (transfer as { id: string }).id,
      p_provider: 'stripe',
      p_reference: sessionId,
      p_status: status,
    })
    if (error) console.error('stripe-webhook: record_transfer_online_payment failed', sessionId, error)
    return
  }

  for (const [table, module_] of [
    ['experience_reservation_requests', 'experiences'],
    ['special_orders', 'specials'],
  ] as const) {
    const { data: item } = await admin
      .from(table)
      .select('id')
      .eq('online_payment_provider', 'stripe')
      .eq('online_payment_reference', sessionId)
      .maybeSingle()
    if (item) {
      const { error } = await admin.rpc('record_item_online_payment', {
        p_module: module_,
        p_id: (item as { id: string }).id,
        p_provider: 'stripe',
        p_reference: sessionId,
        p_status: status,
      })
      if (error) console.error('stripe-webhook: record_item_online_payment failed', sessionId, error)
      return
    }
  }

  console.error('stripe-webhook: no booking found for session', sessionId)
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
