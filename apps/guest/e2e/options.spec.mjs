// Run against a local guest Vite server with dummy Supabase env values.
// GUEST_TEST_URL=http://localhost:5173 npx playwright test e2e/options.spec.mjs
import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 375, height: 760 } })
test('choose a priced option before entering guest details', async ({ page }) => {
  const variants = [30, 45, 60].map((minutes, i) => ({
    name: minutes + ' min', minutes, id: String(minutes), capacity: 5,
    tiers: [{ min: 1, max: 5, mode: 'group', price: [110, 155, 240][i] }],
  }))
  const service = {
    id: 'test', category_id: 'cat', name: 'Gondola Accademia', duration_minutes: null,
    price: null, variants, cancellation_terms: { it: 'In caso di ritardo superiore ai 10 minuti, il gondoliere potrà richiedere di attendere il primo orario disponibile, compatibilmente con le prenotazioni in corso.\n\nPer cancellazioni effettuate entro un’ora dall’orario previsto o in caso di mancata presentazione, verrà addebitata una penale di € 90 al momento del check-out. Inoltre, in caso di mancata presentazione (no-show), il deposito cauzionale di € 20 non sarà rimborsato.' }, max_participants: 5,
  }
  await page.route('**/rest/v1/**', route => {
    const url = route.request().url()
    if (url.includes('book_experience')) return route.fulfill({ json: { id: 'booking' } })
    return route.fulfill({ json: url.includes('experience_categories') ? [{ id: 'cat', name: 'Gondole' }] : [service] })
  })
  await page.goto(new URL('/e2e/options.html', process.env.GUEST_TEST_URL).href)
  await page.getByText('Gondole', { exact: true }).click()
  await page.getByText(service.name, { exact: true }).click()
  const choices = page.locator('.ui-experience-choice')
  await expect(choices).toHaveCount(3)
  await expect(page.locator('input')).toHaveCount(0)
  for (const [index, option] of variants.entries()) {
    await expect(choices.nth(index)).toContainText(option.name)
    await expect(choices.nth(index)).toContainText(option.tiers[0].price + ' € a gruppo')
  }
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(375)
  await choices.nth(1).click()
  await page.locator('#experiences-date').fill('2030-01-01')
  await expect(choices).toHaveCount(0)
  await expect(page.locator('.ui-quote dt')).toHaveText(['Durata', 'Prezzo totale'])
  await expect(page.locator('.ui-quote dd')).toHaveText(['45 min', '155,00 €'])
  await expect(page.getByRole('heading', { name: 'Politiche di cancellazione' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Dettagli della prenotazione' })).toBeVisible()
  await expect(page.getByText('Invia richiesta')).toBeDisabled()
  await page.locator('#accept-experience').click()
  const request = page.waitForRequest('**/rpc/book_experience')
  await page.getByText('Invia richiesta').click()
  expect((await request).postDataJSON()).toMatchObject({
    p_variant_id: '45', p_party_size: 2, p_expected: { total: 155, currency: 'EUR' },
  })
})
