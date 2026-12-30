import { test, expect, type Route } from '@playwright/test'

// Signing out while the dashboard is still loading must not send the rest of
// its requests without a user. Fixture session, no real backend.
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const user = { id: '11111111-1111-1111-1111-111111111111', email: 'partner@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: 4102444800, role: 'authenticated' })}.signature`

test('signing out mid-load sends no request without a user', async ({ page }) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const anonymous: string[] = []
  const held: Route[] = []

  await page.routeWebSocket(/\/realtime\//, () => {})
  await page.route('**/auth/v1/**', (route) =>
    route.request().url().includes('/user') ? route.fulfill({ headers, json: user }) : route.fulfill({ status: 204, headers }),
  )
  await page.route('**/rest/v1/**', (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ headers })
    const name = new URL(request.url()).pathname.split('/').pop() ?? ''
    if (request.headers().authorization !== `Bearer ${token}`) anonymous.push(name)
    if (name === 'partner_capability') {
      held.push(route)
      return
    }
    return route.fulfill({
      headers,
      json: name === 'service_partner_users' ? { service_partner_id: 'p', service_partners: { name: 'Trattoria', kind: 'restaurant' } } : [],
    })
  })
  // supabase-js names its storage key after the API host, known only to the app.
  await page.addInitScript((session) => {
    const read = Storage.prototype.getItem
    let signedOut = false
    const remove = Storage.prototype.removeItem
    Storage.prototype.removeItem = function (key) {
      if (key.endsWith('-auth-token')) signedOut = true
      remove.call(this, key)
    }
    Storage.prototype.getItem = function (key) {
      return read.call(this, key) ?? (key.endsWith('-auth-token') && !signedOut ? session : null)
    }
  }, JSON.stringify({ access_token: token, refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user }))

  await page.goto('/')
  await expect.poll(() => held.length).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Esci' }).click()
  await expect(page.getByRole('heading', { name: 'Bentornato' })).toBeVisible()

  await Promise.all(held.map((route) => route.fulfill({ headers, json: 'manager' })))
  await page.waitForTimeout(500)
  expect(anonymous).toEqual([])
})
