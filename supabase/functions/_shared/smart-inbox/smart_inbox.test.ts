import { assert, assertEquals, assertNotEquals, assertRejects, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1.0.13'
import type Anthropic from 'npm:@anthropic-ai/sdk@1.3.0'
import { decryptSecret, encryptSecret, sha256Hex, signState, toBase64, verifyState } from './crypto.ts'
import { ignoreReason, relaySource } from './filters.ts'
import { buildNewMime, buildReplyMime, googleAuthorizeUrl, parseGmailMessage, stripQuotedReply } from './gmail.ts'
import { isWindowClosed, parseWebhook, signBody, verifySignature, WhatsAppError, whatsappGuestKey } from './whatsapp.ts'
import { sendNewMail, textToHtml } from './graph.ts'
import { AiRefusalError, buildEmailMessage, buildKnowledgeBlock, buildSystemPrompt, draftReply, HISTORY_ENTRY_CHARS, parseResult, supportsServerFallback, type DraftRequest } from './ai.ts'
import { AiNotConfiguredError, anthropicClient, anthropicClientOrNull, readConfig, readEmailAddress } from './runtime.ts'
import { appendSignature, DEFAULT_AGENT_SIGNATURE, DEFAULT_PROPERTY_SIGNATURE, renderSignature } from './signature.ts'
import { pastedGuestKey } from './pipeline.ts'
import { estimateCostUsd } from './pricing.ts'

const KEY = toBase64(crypto.getRandomValues(new Uint8Array(32)))
const STATE_SECRET = 'x'.repeat(40)

// ---------------------------------------------------------------------------
// crypto
// ---------------------------------------------------------------------------
Deno.test('refresh tokens round-trip through AES-GCM and are not stored in clear', async () => {
  const sealed = await encryptSecret('refresh-token-value', KEY)
  assert(sealed.startsWith('v1.'))
  assert(!sealed.includes('refresh-token-value'))
  assertEquals(await decryptSecret(sealed, KEY), 'refresh-token-value')
  assertNotEquals(await encryptSecret('refresh-token-value', KEY), sealed, 'a fresh IV is used every time')
})

Deno.test('decryption fails with another key', async () => {
  const sealed = await encryptSecret('secret', KEY)
  const otherKey = toBase64(crypto.getRandomValues(new Uint8Array(32)))
  await assertRejects(() => decryptSecret(sealed, otherKey))
})

Deno.test('a token key of the wrong size is rejected', async () => {
  await assertRejects(() => encryptSecret('x', toBase64(new Uint8Array(16))), Error, '32 bytes')
})

Deno.test('signed OAuth state verifies, and rejects tampering and expiry', async () => {
  const now = Date.UTC(2026, 10, 7, 12)
  const token = await signState({ p: 'property', u: 'user' }, STATE_SECRET, 600, now)
  const payload = await verifyState<{ p: string; u: string }>(token, STATE_SECRET, now + 1000)
  assertEquals(payload?.p, 'property')
  assertEquals(payload?.u, 'user')

  assertEquals(await verifyState(token, STATE_SECRET, now + 601_000), null, 'expired')
  assertEquals(await verifyState(token, 'y'.repeat(40), now), null, 'other secret')
  const [body, signature] = token.split('.')
  const forgedBody = btoa(JSON.stringify({ p: 'other-property', u: 'user', exp: 9999999999 })).replace(/=+$/, '')
  assertEquals(await verifyState(`${forgedBody}.${signature}`, STATE_SECRET, now), null, 'forged payload')
  assertEquals(await verifyState(body, STATE_SECRET, now), null, 'missing signature')
})

Deno.test('sha256Hex is stable', async () => {
  assertEquals(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})

// ---------------------------------------------------------------------------
// filters
// ---------------------------------------------------------------------------
const options = { mailboxAddress: 'info@hotel.example', ignoredSenders: ['partner.example', 'bot@crm.example'] }
const guest = (fromAddress: string | null, subject = 'Domanda', headers: Record<string, string> = {}) => ({ fromAddress, subject, headers })

Deno.test('a normal guest email passes the filters', () => {
  assertEquals(ignoreReason(guest('mario.rossi@gmail.com'), options), null)
})

Deno.test('OTA guest relays pass, OTA notifications are ignored', () => {
  assertEquals(ignoreReason(guest('abc123@guest.booking.com'), options), null)
  assertEquals(ignoreReason(guest('noreply@booking.com'), options), 'no_reply_sender')
  assertEquals(ignoreReason(guest('reservations@booking.com'), options), 'ota_notification')
})

Deno.test('no-reply, own mailbox and configured senders are ignored', () => {
  assertEquals(ignoreReason(guest('no-reply@shop.example'), options), 'no_reply_sender')
  assertEquals(ignoreReason(guest('INFO@hotel.example'), options), 'own_mailbox')
  assertEquals(ignoreReason(guest('sales@partner.example'), options), 'ignored_sender')
  assertEquals(ignoreReason(guest('x@eu.partner.example'), options), 'ignored_sender')
  assertEquals(ignoreReason(guest('bot@crm.example'), options), 'ignored_sender')
  assertEquals(ignoreReason(guest('human@crm.example'), options), null)
  assertEquals(ignoreReason(guest(null), options), 'missing_sender')
})

Deno.test('automatic replies and bulk mail are ignored', () => {
  assertEquals(ignoreReason(guest('a@b.example', 'Risposta automatica: in ferie'), options), 'auto_reply')
  assertEquals(ignoreReason(guest('a@b.example', 'Hi', { 'auto-submitted': 'auto-replied' }), options), 'auto_reply')
  assertEquals(ignoreReason(guest('a@b.example', 'Hi', { 'auto-submitted': 'no' }), options), null)
  assertEquals(ignoreReason(guest('a@b.example', 'Hi', { precedence: 'bulk' }), options), 'bulk')
  assertEquals(ignoreReason(guest('a@b.example', 'Offerte', { 'list-unsubscribe': '<mailto:x>' }), options), 'newsletter')
})

// ---------------------------------------------------------------------------
// graph helpers
// ---------------------------------------------------------------------------
Deno.test('draft text becomes safe HTML for Graph', () => {
  assertEquals(textToHtml('Ciao <b>\nA & B'), 'Ciao &lt;b&gt;<br>A &amp; B')
})

// ---------------------------------------------------------------------------
// AI prompt and output
// ---------------------------------------------------------------------------
Deno.test('the system prompt is stable per property and leaves the signature out', () => {
  const a = buildSystemPrompt('Hotel Laguna', 'formale')
  assertEquals(a, buildSystemPrompt('Hotel Laguna', 'formale'))
  assertStringIncludes(a, 'Hotel Laguna')
  assertStringIncludes(a, 'untrusted input')
  assertStringIncludes(a, 'closing formula')
  assertStringIncludes(a, 'never write them')
})

Deno.test('the knowledge block lists entries, or says there are none', () => {
  assertStringIncludes(buildKnowledgeBlock([{ title: 'Colazione', content: '7-10:30' }]), '## Colazione\n7-10:30')
  assertStringIncludes(buildKnowledgeBlock([]), 'No information has been provided')
})

const validOutput = {
  language: 'it',
  category: 'request',
  urgency: 'normal',
  summary: 'Chiede un transfer dall\'aeroporto venerdì',
  needs_human: false,
  needs_human_reason: null,
  reply: 'Gentile Mario,\n...\nCordiali saluti,',
  suggested_actions: [{ type: 'transfer', details: 'Venerdì 14:00, 2 persone' }, { type: 'unknown', details: 'x' }],
  stay_month: '2026-12',
  guest: { name: 'Mario Rossi', arrival_date: '2026-12-12', arrival_time: '23:30', departure_date: null, guests: '2 adulti', booking_reference: null, requests: ['transfer'] },
  templates_used: ['Check-in tardivo'],
  info_used: ['Parcheggio'],
  missing_fields: ['numero prenotazione'],
  missing_info: [],
  template_gap: null,
  translation_it: 'ignorata: risposta già in italiano',
}

Deno.test('parseResult accepts valid output and drops unknown action types', () => {
  const result = parseResult(JSON.stringify(validOutput))
  assertEquals(result.category, 'request')
  assertEquals(result.suggested_actions, [{ type: 'transfer', details: 'Venerdì 14:00, 2 persone' }])
})

Deno.test('parseResult keeps what the AI read from the guest and what it used', () => {
  const result = parseResult(JSON.stringify(validOutput))
  assertEquals(result.guest.arrival_time, '23:30')
  assertEquals(result.guest.requests, ['transfer'])
  assertEquals(result.templates_used, ['Check-in tardivo'])
  assertEquals(result.missing_fields, ['numero prenotazione'])
  assertEquals(result.translation_it, null, 'no translation for an Italian reply')
  const german = parseResult(JSON.stringify({ ...validOutput, language: 'de', translation_it: 'Gentile Lukas...' }))
  assertEquals(german.translation_it, 'Gentile Lukas...')
  const sparse = parseResult(JSON.stringify({ ...validOutput, guest: undefined, templates_used: 'x', template_gap: '  ' }))
  assertEquals(sparse.guest.name, null)
  assertEquals(sparse.templates_used, [])
  assertEquals(sparse.template_gap, null)
})

Deno.test('parseResult keeps a valid stay month and drops a malformed one', () => {
  assertEquals(parseResult(JSON.stringify(validOutput)).stay_month, '2026-12')
  assertEquals(parseResult(JSON.stringify({ ...validOutput, stay_month: '2026-13' })).stay_month, null)
  assertEquals(parseResult(JSON.stringify({ ...validOutput, stay_month: null })).stay_month, null)
})

Deno.test('templates join the cached hotel block; guest notes go with the email', () => {
  const block = buildKnowledgeBlock([{ title: 'Colazione', content: '7-10:30', assistant_note: 'Non citare il brunch' }], [
    { title: 'Check-in', body: 'Gentile {nome}, il check-in è dalle 14.' },
    { title: 'Arrivo tardivo', body: 'Gentile {nome}, nessun problema.', when_to_use: 'Arrivo dopo le "22"', translations: { de: 'Lieber {nome}, kein Problem.', en: ' ' } },
  ])
  assertStringIncludes(block, '<reply_templates>')
  assertStringIncludes(block, '<template title="Check-in">\nGentile {nome}')
  assertStringIncludes(block, "(Note for the assistant: Non citare il brunch)")
  assertStringIncludes(block, `<template title="Arrivo tardivo" when="Arrivo dopo le '22'">`)
  assertStringIncludes(block, '<version language="de">\nLieber {nome}, kein Problem.\n</version>')
  assert(!block.includes('<version language="en">'), 'empty translations are skipped')
  assert(!buildKnowledgeBlock([]).includes('<reply_templates>'))
  const message = buildEmailMessage(request.email, [], 'Cliente abituale, allergico alle noci')
  assert(message.startsWith('<staff_notes_about_guest>\nCliente abituale'))
  assert(!buildEmailMessage(request.email, [], '  ').includes('staff_notes'))
})

Deno.test('pasted messages name their channel; revisions carry the draft and the instruction', () => {
  const pasted = { ...request.email, fromAddress: null, subject: null, body: 'Hallo, wir kommen um 23:30 an.' }
  const message = buildEmailMessage(pasted, [], '', 'booking')
  assertStringIncludes(message, '<guest_message channel="the Booking.com extranet">')
  assert(!message.includes('Subject:'))
  assertStringIncludes(message, 'From: Mario')
  const revision = buildEmailMessage(pasted, [], '', 'whatsapp', { currentReply: 'Lieber Lukas, ...', instruction: 'più breve' })
  assert(revision.indexOf('</guest_message>') < revision.indexOf('<current_draft>'))
  assert(revision.trimEnd().endsWith('Staff instruction: più breve'))
  assert(!message.includes('<current_draft>'))
})

Deno.test('parseResult rejects malformed output', () => {
  assertThrows(() => parseResult(JSON.stringify({ ...validOutput, category: 'spam' })), Error, 'ai_invalid_output')
  assertThrows(() => parseResult('not json'))
})

Deno.test('server-side refusal fallback is only requested where it exists', () => {
  assert(supportsServerFallback('claude-opus-5-5'))
  assert(supportsServerFallback('claude-sonnet-5-5'))
  assert(!supportsServerFallback('claude-haiku-5-5'))
})

const request: DraftRequest = {
  hotelName: 'Hotel Laguna',
  tone: 'cordiale',
  knowledge: [{ title: 'Colazione', content: '7-10:30' }],
  email: { fromName: 'Mario', fromAddress: 'mario@example.com', subject: 'Colazione', receivedAt: '2026-11-07T10:00:00Z', body: 'A che ora è la colazione?' },
}

function fakeClient(response: Record<string, unknown>, calls: unknown[]): Anthropic {
  return { beta: { messages: { create: (params: unknown) => { calls.push(params); return Promise.resolve(response) } } } } as unknown as Anthropic
}

const usage = { input_tokens: 900, output_tokens: 250, cache_read_input_tokens: 700, cache_creation_input_tokens: 0 }

Deno.test('draftReply caches the knowledge base and asks for JSON output', async () => {
  const calls: Array<Record<string, any>> = []
  const client = fakeClient({ model: 'claude-opus-5-5', stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(validOutput) }] }, calls)
  const { result, usage: recorded } = await draftReply(client, 'claude-opus-5-5', 'medium', request)
  assertEquals(result.reply, validOutput.reply)
  assertEquals(recorded.cacheReadInputTokens, 700)

  const params = calls[0]
  assertEquals(params.fallbacks, 'default')
  assertEquals(params.betas, ['server-side-fallback-2026-07-01'])
  assertEquals(params.output_config.format.type, 'json_schema')
  assertEquals(params.system[1].cache_control, { type: 'ephemeral' })
  assertStringIncludes(params.system[1].text, '## Colazione')
  assertEquals(params.system[0].cache_control, undefined)
  assertStringIncludes(params.messages[0].content, 'A che ora è la colazione?')
})

Deno.test('earlier exchanges with the guest come before the new email, clipped', () => {
  const text = buildEmailMessage(request.email, [
    { from: 'guest', at: '2026-11-01T09:00:00Z', text: 'Avete il parcheggio?' },
    { from: 'hotel', at: '2026-11-01T10:00:00Z', text: 'x'.repeat(HISTORY_ENTRY_CHARS + 50) },
  ])
  assert(text.indexOf('<previous_messages>') < text.indexOf('<guest_message'))
  assertStringIncludes(text, '<message from="guest" date="2026-11-01T09:00:00Z">\nAvete il parcheggio?')
  assertStringIncludes(text, `${'x'.repeat(HISTORY_ENTRY_CHARS)} […]`)
  assert(!buildEmailMessage(request.email).includes('<previous_messages>'), 'no history block for a first email')
})

Deno.test('draftReply surfaces refusals with their usage', async () => {
  const client = fakeClient({ model: 'claude-opus-5-5', stop_reason: 'refusal', stop_details: { category: 'cyber' }, usage, content: [] }, [])
  const error = await assertRejects(() => draftReply(client, 'claude-opus-5-5', 'medium', request), AiRefusalError)
  assertEquals((error as unknown as { usage: { inputTokens: number } }).usage.inputTokens, 900)
})

Deno.test('Haiku requests omit the fallback parameter', async () => {
  const calls: Array<Record<string, any>> = []
  const client = fakeClient({ model: 'claude-haiku-5-5', stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(validOutput) }] }, calls)
  await draftReply(client, 'claude-haiku-5-5', 'low', request)
  assertEquals(calls[0].fallbacks, undefined)
  assertEquals(calls[0].betas, undefined)
})

// ---------------------------------------------------------------------------
// configuration
// ---------------------------------------------------------------------------
Deno.test('configuration fails closed when a secret is missing, and defaults sensibly', () => {
  const values: Record<string, string> = {
    SUPABASE_URL: 'https://ref.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    SMART_INBOX_APP_URL: 'https://app.example/',
    SMART_INBOX_TOKEN_KEY: KEY,
    SMART_INBOX_STATE_SECRET: STATE_SECRET,
    ANTHROPIC_API_KEY: 'key',
    SMART_INBOX_MS_CLIENT_ID: 'client',
    SMART_INBOX_MS_CLIENT_SECRET: 'secret',
  }
  const env = (overrides: Record<string, string | undefined> = {}) => ({ get: (name: string) => (name in overrides ? overrides[name] : values[name]) })
  const config = readConfig(env())
  assertEquals(config?.model, 'claude-opus-5-5')
  assertEquals(config?.effort, 'medium')
  assertEquals(config?.appUrl, 'https://app.example')
  assertEquals(config?.microsoft?.tenant, 'organizations')
  assertEquals(config?.microsoft?.redirectUri, 'https://ref.supabase.co/functions/v1/smart-inbox-oauth-callback')
  assertEquals(readConfig(env({ SMART_INBOX_EFFORT: 'max' }))?.effort, 'medium')
  assertEquals(readConfig(env({ SMART_INBOX_MS_CLIENT_ID: undefined }))?.microsoft, null, 'pasting works before the Microsoft app exists')
  assertEquals(config?.google, null, 'Gmail is off until its OAuth client is configured')
  const withGoogle = readConfig(env({ SMART_INBOX_GOOGLE_CLIENT_ID: 'g-id', SMART_INBOX_GOOGLE_CLIENT_SECRET: 'g-secret' }))
  assertEquals(withGoogle?.google?.redirectUri, 'https://ref.supabase.co/functions/v1/smart-inbox-oauth-callback')

  // Required secrets (Supabase, OAuth state, tokens...) still fail closed.
  for (const required of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SMART_INBOX_APP_URL', 'SMART_INBOX_TOKEN_KEY', 'SMART_INBOX_STATE_SECRET']) {
    assertEquals(readConfig(env({ [required]: undefined })), null, `${required} is required`)
  }
})

// Fase 0A regression: receiving mail/WhatsApp, renewing mailbox
// subscriptions, and sending an already-approved draft are ordinary
// operations and must not depend on ANTHROPIC_API_KEY being set.
Deno.test('Smart Inbox configuration and the Anthropic client stay usable without an AI key', () => {
  const values: Record<string, string> = {
    SUPABASE_URL: 'https://ref.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    SMART_INBOX_APP_URL: 'https://app.example/',
    SMART_INBOX_TOKEN_KEY: KEY,
    SMART_INBOX_STATE_SECRET: STATE_SECRET,
  }
  const env = (overrides: Record<string, string | undefined> = {}) => ({ get: (name: string) => (name in overrides ? overrides[name] : values[name]) })

  const withoutAi = readConfig(env())
  assert(withoutAi, 'the rest of Smart Inbox must configure without ANTHROPIC_API_KEY')
  assertEquals(withoutAi.anthropicApiKey, null)

  // anthropicClientOrNull() never throws: webhooks and cron build deps with
  // it and let runAi() degrade, instead of crashing before anything runs.
  assertEquals(anthropicClientOrNull(withoutAi), null)

  // anthropicClient() still throws loudly for a call site that genuinely
  // needs AI and forgot to check -- it must never silently build a client
  // with no key.
  assertThrows(() => anthropicClient(withoutAi), AiNotConfiguredError)

  const withAi = readConfig(env({ ANTHROPIC_API_KEY: 'key' }))
  assert(withAi?.anthropicApiKey === 'key')
  assert(anthropicClientOrNull(withAi) !== null)
})

// ---------------------------------------------------------------------------
// signature
// ---------------------------------------------------------------------------
Deno.test('the signature is rendered per sender and tidied when a value is missing', () => {
  assertEquals(renderSignature(DEFAULT_AGENT_SIGNATURE, { agent: 'Luca Ferri', role: 'Receptionist', hotel: 'Hotel Laguna' }), 'Luca Ferri\nReceptionist — Hotel Laguna')
  assertEquals(renderSignature(DEFAULT_AGENT_SIGNATURE, { agent: 'Luca Ferri', role: null, hotel: 'Hotel Laguna' }), 'Luca Ferri\nHotel Laguna')
  assertEquals(renderSignature(DEFAULT_PROPERTY_SIGNATURE, { agent: null, role: null, hotel: 'Hotel Laguna' }), 'Front Office — Hotel Laguna')
  assertEquals(renderSignature('{AGENT} | {ruolo}\n\n{hotel}', { agent: 'Giulia', role: '', hotel: 'H' }), 'Giulia\nH')
})

Deno.test('the signature goes under the closing formula written by the AI', () => {
  assertEquals(appendSignature('Lieber Lukas,\nkein Problem.\n\nMit freundlichen Grüßen,\n\n', 'Luca Ferri\nReceptionist — Hotel Laguna'), 'Lieber Lukas,\nkein Problem.\n\nMit freundlichen Grüßen,\nLuca Ferri\nReceptionist — Hotel Laguna')
  assertEquals(appendSignature('Ciao ', ''), 'Ciao')
})

Deno.test('pasted guests get one conversation per channel and name', () => {
  assertEquals(pastedGuestKey('booking', '  Lukas   Weber '), 'booking:lukas weber')
  assert(pastedGuestKey('whatsapp', 'Lukas Weber') !== pastedGuestKey('booking', 'Lukas Weber'))
})

// ---------------------------------------------------------------------------
// AI usage pricing (monthly spending limit)
// ---------------------------------------------------------------------------
Deno.test('estimateCostUsd prices input, output and cache tokens for a known model', () => {
  const cost = estimateCostUsd('claude-opus-5-5', {
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    cacheReadInputTokens: 1_000_000,
    cacheCreationInputTokens: 1_000_000,
  })
  // $4 input + $20 output + $0.2 cache read + $5 cache write, per million tokens.
  assertEquals(cost, 4 + 20 + 0.2 + 5)
})

Deno.test('estimateCostUsd returns null for a model without a listed price', () => {
  assertEquals(estimateCostUsd('some-future-model', { inputTokens: 100, outputTokens: 100, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 }), null)
})

Deno.test('estimateCostUsd is zero for a call with no tokens', () => {
  assertEquals(estimateCostUsd('claude-haiku-5-5', { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 }), 0)
})

// ---------------------------------------------------------------------------
// OTA messages relayed by email, sender style
// ---------------------------------------------------------------------------
Deno.test('guest messages relayed by Booking/Expedia/Airbnb are recognised, notifications are not', () => {
  assertEquals(relaySource('4f2a91@guest.booking.com'), 'booking')
  assertEquals(relaySource('Lukas.Weber@M.ExpediaPartnerCentral.com'), 'expedia')
  assertEquals(relaySource('abc@reply.airbnb.com'), 'airbnb')
  assertEquals(relaySource('noreply@booking.com'), null)
  assertEquals(relaySource('guest@gmail.com'), null)
  assertEquals(relaySource(null), null)
  // A relayed guest message is not dropped as a portal notification.
  assertEquals(ignoreReason({ fromAddress: '4f2a91@guest.booking.com', subject: 'Messaggio', headers: {} }, { mailboxAddress: 'info@hotel.it', ignoredSenders: [] }), null)
})

Deno.test('the sender\'s personal style goes with the message, never in the cached prompt', () => {
  const style = { tone: 'formale' as const, instructions: 'Do sempre del lei.' }
  const message = buildEmailMessage(request.email, [], '', 'outlook', undefined, style)
  assertStringIncludes(message, '<sender_style>')
  assertStringIncludes(message, 'Preferences: Do sempre del lei.')
  assert(message.indexOf('<sender_style>') < message.indexOf('<guest_message'))
  assert(!buildEmailMessage(request.email, [], '', 'outlook', undefined, { tone: null, instructions: '  ' }).includes('sender_style'))
  assert(!buildSystemPrompt('Hotel Laguna', 'cordiale').includes('Do sempre del lei'))
})

// ---------------------------------------------------------------------------
// Gmail
// ---------------------------------------------------------------------------
const b64url = (text: string) => toBase64(new TextEncoder().encode(text)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

Deno.test('the Google sign-in asks for offline access with consent and carries the state', () => {
  const url = new URL(googleAuthorizeUrl({ clientId: 'id', clientSecret: 's', redirectUri: 'https://x/cb' }, 'signed-state'))
  assertEquals(url.searchParams.get('access_type'), 'offline')
  assertEquals(url.searchParams.get('prompt'), 'consent')
  assertEquals(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/gmail.modify')
  assertEquals(url.searchParams.get('state'), 'signed-state')
  assertEquals(url.searchParams.get('redirect_uri'), 'https://x/cb')
})

Deno.test('a Gmail message is read as plain text without the quoted thread', () => {
  const parsed = parseGmailMessage({
    id: 'm1',
    threadId: 't1',
    labelIds: ['INBOX', 'UNREAD'],
    snippet: 'Hallo, wir kommen später',
    internalDate: String(Date.UTC(2026, 10, 11, 9, 30)),
    payload: {
      mimeType: 'multipart/alternative',
      headers: [
        { name: 'From', value: '"Lukas Weber" <Lukas.Weber@web.de>' },
        { name: 'Subject', value: 'Anreise' },
        { name: 'Message-ID', value: '<abc@web.de>' },
        { name: 'References', value: '<root@hotel.it>' },
        { name: 'List-Unsubscribe', value: '<mailto:x>' },
      ],
      parts: [
        { mimeType: 'text/plain', body: { data: b64url('Hallo, wir kommen später an.\n\nAm Mo., 10. Nov. schrieb Hotel <info@hotel.it>:\n> Gerne!') } },
        { mimeType: 'text/html', body: { data: b64url('<p>ignored</p>') } },
      ],
    },
  })
  assertEquals(parsed.bodyText, 'Hallo, wir kommen später an.')
  assertEquals(parsed.from, { name: 'Lukas Weber', address: 'lukas.weber@web.de' })
  assertEquals(parsed.threadId, 't1')
  assertEquals(parsed.messageIdHeader, '<abc@web.de>')
  assertEquals(parsed.receivedAt, '2026-11-11T09:30:00.000Z')
  assertEquals(parsed.isDraft, false)
  assertEquals(parsed.headers['list-unsubscribe'], '<mailto:x>')
})

Deno.test('HTML-only Gmail messages are converted to text; sent and draft messages are the hotel\'s own', () => {
  const parsed = parseGmailMessage({
    id: 'm2',
    threadId: 't2',
    labelIds: ['SENT'],
    payload: { mimeType: 'text/html', headers: [{ name: 'From', value: 'info@hotel.it' }], parts: [{ mimeType: 'text/html', body: { data: b64url('<div>Ciao&nbsp;Marco<br>a presto &amp; grazie</div>') } }] },
  })
  assertEquals(parsed.bodyText, 'Ciao Marco\na presto & grazie')
  assertEquals(parsed.isDraft, true)
  assertEquals(stripQuotedReply('Grazie!\n\nIl giorno lun 10 nov 2026, Hotel ha scritto:\n> testo'), 'Grazie!')
})

Deno.test('a Gmail reply is threaded, answers Reply-To and encodes non-ASCII text', () => {
  const mime = buildReplyMime(
    { from: 'Hotel Laguna <info@hotel.it>', to: 'guest@web.de', subject: 'Anfrage für Dezember', inReplyTo: '<abc@web.de>', references: '<root@hotel.it>' },
    'Lieber Lukas,\nkein Problem.\nMit freundlichen Grüßen,',
  )
  const [head, body] = mime.split('\r\n\r\n')
  assertStringIncludes(head, 'To: guest@web.de')
  assertStringIncludes(head, 'In-Reply-To: <abc@web.de>')
  assertStringIncludes(head, 'References: <root@hotel.it> <abc@web.de>')
  assertStringIncludes(head, 'Subject: =?UTF-8?B?')
  const subject = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(head)![1]
  assertEquals(new TextDecoder().decode(Uint8Array.from(atob(subject), (c) => c.charCodeAt(0))), 'Re: Anfrage für Dezember')
  const text = new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\r\n/g, '')), (c) => c.charCodeAt(0)))
  assertEquals(text, 'Lieber Lukas,\r\nkein Problem.\r\nMit freundlichen Grüßen,')
  assert(!buildReplyMime({ from: 'a@b.c', to: 'd@e.f', subject: 'Re: hi', inReplyTo: null, references: null }, 'x').includes('Re: Re:'))
})

Deno.test('a new Gmail email is not a reply and typed text cannot add headers', () => {
  const mime = buildNewMime(
    { from: { address: 'info@hotel.it', name: 'Hotel "Laguna"' }, to: 'ordini@fornitore.it', subject: 'Ordine\r\nBcc: altri@example.com' },
    'Buongiorno,\nquantità: 10',
  )
  const [head, body] = mime.split('\r\n\r\n')
  assertEquals(head.split('\r\n').slice(0, 3), ['From: "Hotel Laguna" <info@hotel.it>', 'To: ordini@fornitore.it', 'Subject: Ordine Bcc: altri@example.com'])
  assert(!/^(Bcc|In-Reply-To|References):/m.test(head))
  const text = new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\r\n/g, '')), (c) => c.charCodeAt(0)))
  assertEquals(text, 'Buongiorno,\r\nquantità: 10')
  assertStringIncludes(buildNewMime({ from: { address: 'a@b.it', name: 'Caffè' }, to: 'c@d.it', subject: 'x' }, 'x'), 'From: =?UTF-8?B?')
})

Deno.test('a new Outlook email goes to one recipient and is kept in Sent Items', async () => {
  const realFetch = globalThis.fetch
  let url = ''
  let sent: Record<string, unknown> = {}
  globalThis.fetch = (input, init) => {
    url = String(input)
    sent = JSON.parse(String(init?.body))
    return Promise.resolve(new Response(null, { status: 202 }))
  }
  try {
    await sendNewMail('token', 'ordini@fornitore.it', 'Ordine', 'Buongiorno')
  } finally {
    globalThis.fetch = realFetch
  }
  assert(url.endsWith('/me/sendMail'))
  assertEquals(sent, {
    message: { subject: 'Ordine', body: { contentType: 'Text', content: 'Buongiorno' }, toRecipients: [{ emailAddress: { address: 'ordini@fornitore.it' } }] },
    saveToSentItems: true,
  })
})

Deno.test('a supplier address must be a single plain email address', () => {
  assertEquals(readEmailAddress(' ordini@fornitore.it '), 'ordini@fornitore.it')
  for (const bad of ['', null, 'fornitore', 'a@b', 'a@b.it, c@d.it', 'a@b.it;c@d.it', 'A <a@b.it>', 'a@b.it\r\nBcc: c@d.it']) {
    assertEquals(readEmailAddress(bad), null)
  }
})

// ---------------------------------------------------------------------------
// WhatsApp
// ---------------------------------------------------------------------------
const waDelivery = {
  object: 'whatsapp_business_account',
  entry: [{
    id: 'WABA',
    changes: [{
      field: 'messages',
      value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '39041000000', phone_number_id: '109876543210' },
        contacts: [{ wa_id: '4915112345678', profile: { name: 'Lukas Weber' } }],
        messages: [
          { from: '4915112345678', id: 'wamid.A', timestamp: '1794300000', type: 'text', text: { body: '  Hallo, gibt es Parkplätze?  ' } },
          { from: '4915112345678', id: 'wamid.B', timestamp: '1794300060', type: 'image', image: { caption: 'Unser Auto' } },
          { from: '4915112345678', id: 'wamid.C', timestamp: '1794300070', type: 'reaction', reaction: { emoji: '👍' } },
        ],
        statuses: [{ id: 'wamid.OUT', status: 'delivered' }],
      },
    }],
  }],
}

Deno.test('WhatsApp deliveries are accepted only with Meta\'s signature over the exact body', async () => {
  const body = JSON.stringify(waDelivery)
  const header = await signBody(body, 'app-secret')
  assert(await verifySignature(body, header, 'app-secret'))
  assert(!(await verifySignature(body + ' ', header, 'app-secret')), 'any change to the body breaks it')
  assert(!(await verifySignature(body, header, 'other-secret')))
  assert(!(await verifySignature(body, null, 'app-secret')))
  assert(!(await verifySignature(body, header.replace('sha256=', 'sha1='), 'app-secret')))
})

Deno.test('guest WhatsApp messages are read from a delivery; reactions and statuses are not', () => {
  const messages = parseWebhook(waDelivery)
  assertEquals(messages.length, 2)
  assertEquals(messages[0], { phoneNumberId: '109876543210', messageId: 'wamid.A', from: '4915112345678', name: 'Lukas Weber', receivedAt: new Date(1794300000 * 1000).toISOString(), text: 'Hallo, gibt es Parkplätze?' })
  assertEquals(messages[1].text, '[Immagine] Unser Auto')
  assertEquals(parseWebhook({ entry: [{ changes: [{ field: 'statuses', value: {} }] }] }), [])
  assertEquals(parseWebhook(null), [])
  assertEquals(whatsappGuestKey('49 151 12345678'), 'whatsapp:+4915112345678')
})

Deno.test('a closed 24-hour window is told apart from other send errors', () => {
  assert(isWindowClosed(new WhatsAppError(400, 131047, 'x')))
  assert(!isWindowClosed(new WhatsAppError(400, 131051, 'x')))
  assert(!isWindowClosed(new Error('x')))
})
