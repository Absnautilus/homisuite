import { test, expect } from '@playwright/test'

// Mount the actual dashboard behind a fixture session. No live credentials or writes.
test.use({ locale: 'it-IT' })
test('taxi account can handle linked experiences and transfers together', async ({ page }) => {
  await page.route('**/rest/v1/**', (route) => {
    const fixtures: Record<string, unknown[]> = {
      service_partner_users: [
        { service_partner_id: 'p', service_partners: { name: 'Laguna Mobility', kind: 'taxi_company' } },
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
  await page.getByRole('tab', { name: 'Profilo', exact: true }).click()
  await expect(page.getByText('Servizi offerti')).toBeVisible()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await page.getByLabel('Numero di mezzi').fill('3')
  await page.getByRole('button', { name: 'Salva bozza' }).click()
  await expect(page.getByText('Bozza salvata')).toBeVisible()
})
