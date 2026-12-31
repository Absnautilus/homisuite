import { test, expect } from '@playwright/test'

const PASSWORD = 'e2e-smoke-test-password-only'
const PARTNER_EMAIL = 'e2e-partner@example.test'

// Always runnable: only needs the dev server up (see playwright.config.ts's
// webServer) and *some* value in apps/partner/.env.local for
// VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY -- client construction doesn't
// make a network call, so a placeholder is enough (same assumption
// apps/web's own e2e/smoke.spec.ts and packages/core-sdk/src/client.test.ts
// already make).
test('shows the login form when signed out', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Bentornato' })).toBeVisible()
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Accedi' })).toBeVisible()
})

// The authenticated test below requires a local Supabase stack
// (`supabase start`), fixtures from scripts/e2e/provision-fixtures.mjs
// (the restaurant-kind partner + its one pending reservation) and local
// URL/anon-key values exposed to Vite. CI creates all of those in a
// disposable stack, the same one apps/web's own authenticated suite runs
// against. Covers only the 'restaurant' kind (ReservationsPanel) -- there
// is no 'taxi_company' fixture (TransfersPanel), to keep this fixture set
// as small as the one new gap (no apps/partner tests at all) actually
// calls for; partner_respond_to_transfer and friends already have their
// own pgTAP coverage (supabase/tests/105_transfers_taxi_company_partner.test.sql).
test('partner logs in, confirms a pending reservation, and logs out', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })

  await page.goto('/')
  await page.getByLabel('Email', { exact: true }).fill(PARTNER_EMAIL)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Accedi' }).click()

  await expect(page.getByRole('complementary').getByText('E2E Partner Restaurant', { exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Sezioni area partner' }).getByRole('button', { name: /Prenotazioni \(1\)/ })).toBeVisible()

  await page.getByRole('navigation', { name: 'Sezioni area partner' }).getByRole('button', { name: /Prenotazioni/ }).click()
  await page.getByRole('button', { name: 'Invia segnalazione' }).click()
  const report = page.getByRole('dialog', { name: 'Invia segnalazione' })
  await expect(report.getByRole('checkbox', { name: 'Ricontatto' })).not.toBeChecked()
  await report.getByRole('button', { name: 'Chiudi', exact: true }).last().click()
  await expect(report).toBeHidden()

  const card = page.locator('.partner-card').filter({ hasText: 'E2E Partner Guest' })
  await expect(card).toBeVisible()
  await expect(card.getByText('Da confermare')).toBeVisible()

  await card.getByRole('button', { name: 'Conferma' }).click()
  await expect(page.getByRole('navigation', { name: 'Sezioni area partner' }).getByRole('button', { name: 'Prenotazioni', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Storico/ }).click()
  await expect(page.locator('.partner-card').filter({ hasText: 'E2E Partner Guest' }).getByText('Confermata')).toBeVisible()

  await page.getByRole('button', { name: 'Esci' }).click()
  await expect(page.getByRole('heading', { name: 'Bentornato' })).toBeVisible()

  expect(consoleErrors).toEqual([])
})
