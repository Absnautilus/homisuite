// Small transactional-email sender reused by any edge function that needs
// to deliver a real email instead of relying on Supabase Auth's own mailer
// -- its default sender has a very low send quota, meant for local
// development, not real invite volume (confirmed first-hand: a batch of
// invite-service-partner-user calls started failing generically once that
// quota was hit). Mirrors early-access-signup's own
// EMAIL_PROVIDER/RESEND_API_KEY pattern, the only other place in this repo
// that already sends outbound email, reused here instead of duplicated.

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export interface SendEmailInput {
  from: string
  to: string
  subject: string
  text: string
  html: string
}

export async function sendTransactionalEmail(
  input: SendEmailInput,
  env: typeof Deno.env = Deno.env,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const provider = (env.get('EMAIL_PROVIDER') ?? 'resend').toLowerCase()
  if (provider !== 'resend') throw new Error(`unsupported_email_provider_${provider}`)
  const apiKey = env.get('RESEND_API_KEY')
  if (!apiKey) throw new Error('resend_api_key_missing')
  const response = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: input.from, to: [input.to], subject: input.subject, text: input.text, html: input.html }),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`resend_request_failed_${response.status}_${body}`)
  }
}
