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
  await page.getByRole('tab', { name: 'Centrale Transfer' }).click()
  await expect(page.getByText(/Anna Riva/).first()).toBeVisible()
  await page.getByLabel('Autista', { exact: true }).selectOption('d')
  await expect(page.getByRole('option', { name: /Mini/ })).toBeDisabled()
  await page.getByLabel('Mezzo', { exact: true }).selectOption('v')
  const req = page.waitForRequest('**/rpc/partner_dispatch')
  await page.getByRole('button', { name: 'Assegna', exact: true }).click()
  expect((await req).postDataJSON()).toEqual({ p_transfer: 't', p_driver: 'd', p_vehicle: 'v' })
  await page.getByRole('tab', { name: 'Flotta e listini' }).click()
  await expect(page.getByRole('table')).toContainText('65,00')
  await expect(page.getByRole('table')).toContainText('85,00')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(375)
  await page.setViewportSize({ width: 1400, height: 950 })
  await page.getByRole('tab', { name: 'Profilo', exact: true }).click()
  await expect(page.getByText('Servizi offerti')).toBeVisible()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await page.getByLabel('Numero di mezzi').fill('3')
  await page.getByRole('button', { name: 'Salva bozza' }).click()
  await expect(page.getByText('Bozza salvata')).toBeVisible()
})
