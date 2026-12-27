import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import webpush from 'npm:web-push@3.6.7'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

type MessageRecord = {
  id?: unknown
  property_id?: unknown
  room_number?: unknown
  sender_profile_id?: unknown
  sender_name?: unknown
  target_department?: unknown
  body?: unknown
  kind?: unknown
}

type Body = {
  record?: unknown
}

const DEPARTMENTS = new Set(['housekeeping', 'reception', 'maintenance', 'porter'])

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  try {
    const vapidSubject = Deno.env.get('VAPID_SUBJECT')
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!vapidSubject || !vapidPublicKey || !vapidPrivateKey || !supabaseUrl || !serviceRoleKey) {
      return json({ error: 'server_not_configured' }, 500)
    }

    const body = (await request.json()) as Body
    const record = body.record as MessageRecord | undefined
    const propertyId = readUuid(record?.property_id)
    const senderProfileId = readUuid(record?.sender_profile_id)
    const senderName = typeof record?.sender_name === 'string' ? record.sender_name : 'Staff'
    const roomNumber = typeof record?.room_number === 'string' ? record.room_number : null
    const messageBody = typeof record?.body === 'string' ? record.body : ''
    const targetDepartment = typeof record?.target_department === 'string' && DEPARTMENTS.has(record.target_department) ? record.target_department : null
    if (!propertyId || !messageBody) return json({ error: 'invalid_payload' }, 400)

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })

    const { data: recipients, error: recipientError } = await admin.rpc('housekeeping_message_recipient_profiles', {
      p_property_id: propertyId,
      p_target_department: targetDepartment,
      p_exclude_profile_id: senderProfileId,
    })
    if (recipientError) {
      console.error('notify-housekeeping-message: recipient lookup failed', recipientError)
      return json({ error: 'recipient_lookup_failed' }, 500)
    }
    const profileIds = [...new Set<string>((recipients ?? []).map((row: { profile_id: string }) => row.profile_id))]
    if (profileIds.length === 0) return json({ ok: true, sent: 0, reason: 'no_recipients' }, 200)

    const { data: subscriptions, error: subscriptionsError } = await admin
      .from('device_push_subscriptions')
      .select('endpoint, p256dh, auth')
      .in('profile_id', profileIds)
    if (subscriptionsError) {
      console.error('notify-housekeeping-message: subscription lookup failed', subscriptionsError)
      return json({ error: 'subscription_lookup_failed' }, 500)
    }

    const title = roomNumber ? `${senderName} \u2014 camera ${roomNumber}` : senderName
    const payload = JSON.stringify({
      title,
      body: messageBody,
      data: { propertyId, url: '/housekeeping' },
    })

    let sent = 0
    await Promise.all(
      (subscriptions ?? []).map(async (subscription) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: subscription.endpoint as string,
              keys: {
                p256dh: subscription.p256dh as string,
                auth: subscription.auth as string,
              },
            },
            payload,
          )
          sent++
        } catch (error) {
          const statusCode = (error as { statusCode?: number }).statusCode
          if (statusCode === 404 || statusCode === 410) {
            await admin.from('device_push_subscriptions').delete().eq('endpoint', subscription.endpoint as string)
          } else {
            console.error('notify-housekeeping-message: push failed', statusCode, error)
          }
        }
      }),
    )

    return json({ ok: true, sent, recipients: profileIds.length, subscriptions: subscriptions?.length ?? 0 }, 200)
  } catch (error) {
    console.error('notify-housekeeping-message failed', error)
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
