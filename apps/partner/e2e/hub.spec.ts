import { test, expect } from '@playwright/test'

// Mount the actual dashboard behind a fixture session. No live credentials or writes.
test.use({ locale: 'it-IT' })
test('taxi account can handle linked experiences and transfers together', async ({ page }) => {
  await page.route('**/rest/v1/**', (route) => {
    const fixtures: Record<string, unknown[]> = {
      service_partner_users: [
        { service_partner_id: 'p', service_partners: { name: 'Laguna Mobility', kind: 'taxi_company' } },
      ],
      transfer_drivers: [{ id: 'd', name: 'Marco Riva', active: true }],
      partner_vehicles: [
        { id: 'v', label: 'Van 01', seats: 7, active: true },
        { id: 's', label: 'Mini', seats: 1, active: true },
      ],
      partner_route_prices: [
        {
          id: 'a',
          hotel: 'Hotel Laguna',
          point: 'Marco Polo',
          mode: 'Van',
          rate: 12,
          method: 'percentage',
          basis: 'total',
          tiers: {
            day: { '1-4': 65, '5': 75, '6': 85, '7': 95, '8': 110 },
            night: { '1-4': 85, '5': 95, '6': 105, '7': 115, '8': 130 },
          },
        },
      ],
      transfers: [
        {
          id: 't',
          guest_first_name: 'Anna',
          guest_last_name: 'Riva',
          transfer_date: '2030-04-15',
          transfer_time: '10:15',
          route_from: 'Marco Polo',
          route_to: 'Piazzale Roma',
          hotels: { name: 'Hotel Laguna' },
          status: 'confirmed',
          pax: 2,
          direction: 'arrival',
        },
      ],
      partner_catalog: [
        {
          module: 'experiences',
          item: 'e',
          name: 'Giro in gondola',
          hotel: 'Palazzo delle Arti',
          rate: 12,
          method: 'percentage',
        },
      ],
      partner_requests: [
        {
          module: 'experiences',
          item: 'e',
          id: 'r',
          guest: 'Paolo Conti',
          day: '2030-04-15',
          at_time: '12:00',
          amount: 2,
          status: 'pending',
          total: 155,
        },
      ],
    }
    const key = new URL(route.request().url()).pathname.split('/').pop()!
    return route.fulfill({ json: fixtures[key] ?? [] })
  })
  await page.goto('/e2e/hub.html', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.hub-row')).toHaveCount(2)
  const nav = page.getByRole('navigation')
  await nav.getByRole('button', { name: /Nuove richieste.*1/ }).click()
  await expect(page.locator('.hub-row')).toHaveCount(1)
  await nav.getByRole('button', { name: 'Panoramica' }).click()
  await page.getByRole('button', { name: /Da confermare.*1/ }).click()
  await expect(page.locator('.hub-row')).toHaveCount(1)
  await page.locator('.hub-row').click()
  await expect(page.getByRole('button', { name: 'Conferma', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Azzera' }).click()
  await page.getByLabel('Hotel', { exact: true }).selectOption('Hotel Laguna')
  await expect(page.locator('.hub-row')).toContainText('Marco Polo')
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(375)
  await page.getByRole('button', { name: 'Apri menu' }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Centrale Transfer' }).click()
  await expect(page.getByText(/Anna Riva/).first()).toBeVisible()
  await page.getByLabel('Autista', { exact: true }).selectOption('d')
  await expect(page.getByRole('option', { name: /Mini/ })).toBeDisabled()
  await page.getByLabel('Mezzo', { exact: true }).selectOption('v')
  const req = page.waitForRequest('**/rpc/partner_dispatch')
  await page.getByRole('button', { name: 'Assegna', exact: true }).click()
  expect((await req).postDataJSON()).toEqual({ p_transfer: 't', p_driver: 'd', p_vehicle: 'v' })
  await page.getByRole('button', { name: 'Apri menu' }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Flotta e listini' }).click()
  await expect(page.getByRole('table')).toContainText('65,00')
  await expect(page.getByRole('table')).toContainText('85,00')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(375)
  await page.setViewportSize({ width: 1400, height: 950 })
  await page.getByRole('navigation').getByRole('button', { name: 'Profilo', exact: true }).click()
  await expect(page.getByText('Servizi offerti')).toBeVisible()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await page.getByLabel('Numero di mezzi').fill('3')
  await page.getByRole('button', { name: 'Salva bozza' }).click()
  await expect(page.getByText('Bozza salvata')).toBeVisible()
})

test('manager can preview a listing and record a balance without sending money', async ({ page }) => {
  let paid = false
  await page.route('**/rest/v1/**', async (route) => {
    const key = new URL(route.request().url()).pathname.split('/').pop()!
    if (key === 'partner_record_receipt') paid = true
    const fixtures: Record<string, unknown> = {
      service_partner_users: [
        { service_partner_id: 'p', service_partners: { name: 'Laguna Mobility', kind: 'taxi_company' } },
      ],
      partner_capability: 'manager',
      partner_profile_drafts: [{ fields: { transfer: 'yes', description: 'Servizio aeroportuale', transfer0: '4' } }],
      partner_team: [
        { member: '1', display_name: 'Anna Rossi', capability: 'manager', active: true, me: true },
        { member: '2', display_name: 'Andrea Riva', capability: 'accounts', active: true, me: false },
      ],
      partner_statement: [
        {
          module: 'transfers',
          booking: '11223344',
          hotel: 'Hotel Laguna',
          day: '2030-01-21',
          amount: 15,
          paid_at: paid ? '2030-01-23' : null,
          reference: paid ? 'R-12' : null,
        },
        {
          module: 'experiences',
          booking: '11992244',
          hotel: 'Palazzo delle Arti',
          day: '2030-01-20',
          amount: 28,
          paid_at: '2030-01-22',
          reference: 'R-11',
        },
      ],
    }
    await route.fulfill({ json: fixtures[key] ?? [] })
  })
  await page.goto('/e2e/hub.html', { waitUntil: 'domcontentloaded' })
  await page.getByRole('navigation').getByRole('button', { name: 'Collaboratori' }).click()
  await expect(page.getByLabel('Ruolo di Anna Rossi')).toBeDisabled()
  await expect(page.getByLabel('Ruolo di Andrea Riva')).toBeEnabled()
  await page.getByRole('navigation').getByRole('button', { name: 'Rendiconto' }).click()
  await expect(page.getByText('Movimenti · 2')).toBeVisible()
  await page.getByRole('button', { name: 'Registra saldo' }).click()
  await page.getByLabel('Riferimento contabile').fill('R-12')
  await page.getByRole('button', { name: 'Conferma registrazione' }).click()
  await expect(page.getByText(/R-12/)).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: 'Profilo' }).click()
  await page.getByRole('button', { name: 'Anteprima pubblica' }).click()
  await expect(page.getByRole('dialog')).toContainText('Servizio aeroportuale')
  await expect(page.getByRole('dialog')).not.toContainText('Numero di mezzi')
})

test('statement includes older movements beyond the API row limit', async ({ page }) => {
  await page.route('**/rest/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const offset = Number(url.searchParams.get('offset'))
    const key = url.pathname.split('/').pop()
    if (key === 'partner_statement') {
      const json = Array.from({ length: offset < 1000 ? 500 : 1 }, (_, i) => ({
        booking: String(offset + i),
        module: 'transfers',
        hotel: offset === 1000 ? 'Old Hotel' : 'Hotel A',
        day: '2030-01-21',
        amount: 1,
        paid_at: null,
      }))
      return route.fulfill({ json })
    }
    return route.fulfill({
      json:
        key === 'service_partner_users'
          ? [{ service_partner_id: 'p', service_partners: { name: 'Company', kind: 'taxi_company' } }]
          : key === 'partner_capability'
            ? 'accounts'
            : [],
    })
  })
  await page.goto('/e2e/hub.html', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Collaboratori' })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'Rendiconto' }).click()
  await expect(page.getByText('Movimenti · 1001')).toBeVisible()
  await page.getByLabel('Struttura').selectOption('Old Hotel')
  await expect(page.getByText('Movimenti · 1', { exact: true })).toBeVisible()
})
