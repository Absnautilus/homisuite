import { test, expect } from '@playwright/test'

const PASSWORD = 'e2e-smoke-test-password-only'
const ORG_ADMIN_EMAIL = 'e2e-org-admin@example.test'
const RECEPTIONIST_EMAIL = 'e2e-receptionist@example.test'

async function login(page: import('@playwright/test').Page, email: string) {
  // The one-time welcome tour (HelpButton) opens a full-screen overlay on a
  // browser's first authenticated load, which would sit over every control
  // these tests click. Start as a returning user who has already seen it.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('homisuite.onboarding.seen.v1', '1')
    } catch {
      // Storage unavailable: the tour shows, as it would for a real user.
    }
  })
  await page.goto('/')
  await page.getByLabel('Email o identificativo').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Accedi' }).click()
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
}

// Always runnable: only needs the dev server up (see playwright.config.ts's
// webServer) and *some* value in apps/web/.env.local for
// VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY -- client construction doesn't
// make a network call, so a placeholder is enough (same assumption the
// existing packages/core-sdk/src/client.test.ts unit test makes).
test('shows the login form when signed out', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Bentornato' })).toBeVisible()
  await expect(page.getByLabel('Email o identificativo')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Accedi' })).toBeVisible()
})

// The authenticated tests require a local Supabase stack (`supabase start`),
// fixtures from scripts/e2e/provision-fixtures.mjs and local URL/anon-key
// values exposed to Vite. CI creates all of those in a disposable stack.
test('organization admin logs in, switches property, and logs out', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  // The browser's own "Failed to load resource" console line carries no URL,
  // so record failed responses separately to make a failure diagnosable.
  const failedResponses: string[] = []
  page.on('response', (response) => {
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.request().method()} ${response.url()}`)
  })

  await login(page, ORG_ADMIN_EMAIL)
  await expect(page.locator('.ui-page-header-eyebrow')).toHaveText('Property A1')

  await page.getByRole('button', { name: /Property A1/ }).first().click()
  await page.getByRole('option', { name: /Property A2/ }).click()
  await expect(page.locator('.ui-page-header-eyebrow')).toHaveText('Property A2')

  await page.getByRole('button', { name: 'Menu account di E2E Org Admin' }).click()
  // "Esci" now sits outside the popover as a persistent, always-visible
  // control (see AccountMenu.tsx), not inside the role="menu" popover.
  await page.getByRole('button', { name: 'Esci' }).click()
  await expect(page.getByRole('heading', { name: 'Bentornato' })).toBeVisible()

  expect({ consoleErrors, failedResponses }).toEqual({ consoleErrors: [], failedResponses: [] })
})

test('organization admin sees Team management actions but cannot change own access', async ({ page }) => {
  await login(page, ORG_ADMIN_EMAIL)
  await page.goto('/team')

  await expect(page.getByRole('heading', { name: 'Team' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Crea profilo' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Team' })).toContainText('E2E Org Admin')
  await expect(page.getByRole('table', { name: 'Team' })).toContainText('E2E Receptionist')
  await expect(page.getByRole('switch', { name: 'Stato accesso di E2E Org Admin' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Rimuovi E2E Org Admin' })).toBeDisabled()
})

test('receptionist sees the complete property roster in read-only mode', async ({ page }) => {
  await login(page, RECEPTIONIST_EMAIL)
  await page.goto('/team')

  const team = page.getByRole('table', { name: 'Team' })
  await expect(page.getByRole('heading', { name: 'Team' })).toBeVisible()
  await expect(team).toContainText('E2E Org Admin')
  await expect(team).toContainText('E2E Receptionist')
  await expect(page.getByRole('button', { name: 'Crea profilo' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Modifica E2E/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Rimuovi E2E/ })).toHaveCount(0)
})

test('organization admin reaches shared Core stays from legacy Housekeeping deep link', async ({ page }) => {
  await login(page, ORG_ADMIN_EMAIL)
  await page.goto('/housekeeping')
  await expect(page.getByRole('tab', { name: 'Richieste', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Gestione', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Soggiorni', exact: true })).toHaveCount(0)
  await page.goto('/housekeeping/soggiorni')
  await expect(page).toHaveURL(/\/settings\/stays$/)
  // Soggiorni is a tab of Struttura e Team now, not a page with its own title.
  await expect(page.getByRole('tab', { name: 'Soggiorni', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'Soggiorni attivi' })).toBeVisible()
  await expect(page.getByText(/Rossi/)).toBeVisible()
})

test('organization admin can manage a Housekeeping request category and its item', async ({ page }, testInfo) => {
  const categoryName = `E2E Comfort ${testInfo.retry}`
  const itemName = `E2E Cuscino ${testInfo.retry}`
  await login(page, ORG_ADMIN_EMAIL)
  await page.goto('/housekeeping/admin/menu')

  await expect(page.getByRole('heading', { name: 'Menu richieste' })).toBeVisible()

  // The add panel is closed by default (ItemsPage's addState.open starts
  // false) -- "Nuovo" opens it, defaulting to the "category" tab, so no
  // extra tab click is needed for category creation.
  await page.getByRole('button', { name: 'Nuovo', exact: true }).click()
  await expect(page.getByLabel('Nome categoria')).toBeVisible()
  await page.getByLabel('Nome categoria').fill(categoryName)
  await page.locator('label').filter({ hasText: 'E2E Reception' }).click()
  await expect(page.getByLabel('E2E Reception')).toBeChecked()
  await page.getByRole('button', { name: 'Aggiungi categoria', exact: true }).click()

  // The menu is an accordion list now, not a <table> -- one collapsed row
  // per category, filtered by its own visible text rather than a table role.
  const categoryRow = page.locator('.divide-y.divide-line > div').filter({ hasText: categoryName })
  await expect(categoryRow).toContainText('E2E Reception')

  // Creating the category closes the add panel again (onCategoryCreated ->
  // closeAdd()). Expanding the category's own row reveals its "+ Aggiungi
  // elemento" shortcut, which opens the item form pre-set to this category
  // -- exercising the same "item lands under the right category" behavior
  // the old test checked by hand-picking a <select> option, just verified
  // by reading the selection back instead of choosing it from a dropdown.
  await categoryRow.getByRole('button', { name: 'Espandi o comprimi categoria', exact: true }).click()
  await categoryRow.getByRole('button', { name: '+ Aggiungi elemento', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Categoria *', exact: true })).toHaveText(categoryName)
  await page.getByRole('textbox', { name: 'Nome *', exact: true }).fill(itemName)
  // Without exact:true this also matches the inline "+ Aggiungi elemento"
  // shortcut just clicked above -- Playwright's non-exact name matching is
  // substring-based, and "Aggiungi elemento" is a substring of that.
  await page.getByRole('button', { name: 'Aggiungi elemento', exact: true }).click()
  await expect(page.getByText(itemName, { exact: true })).toBeVisible()

  // Once expanded, categoryRow also contains the new item's own "Rimuovi"
  // button; the category's own sits in the header rendered before that
  // conditional item list in the DOM, so .first() is deterministic here.
  await categoryRow.getByRole('button', { name: 'Rimuovi' }).first().click()
  // The confirm dialog is the shared @homisuite/ui Modal: a role="dialog"
  // section whose aria-labelledby points at the title, with the footer
  // (where the buttons live) as a sibling of the title, not a descendant of
  // it -- the old .locator('..') one-level-up-from-the-title-text trick
  // only reached the header, never the footer, hence the prior timeout.
  const confirmation = page.getByRole('dialog', { name: 'Rimuovere questa categoria?' })
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Rimuovi', exact: true }).click()
  await expect(page.getByText(categoryName, { exact: true })).toHaveCount(0)
  await expect(page.getByText(itemName, { exact: true })).toHaveCount(0)
})

// Fase 1 step 3: a receptionist now holds core.rooms.read/core.stays.manage
// (20261129130000) even without core.property.manage/core.staff.manage, so
// HousekeepingModuleGate's canUseCoreInventory recognizes them too -- same
// shared-core-nav redirect as the organization admin below, not just its own
// "Richieste" queue with Soggiorni as a Housekeeping tab.
test('receptionist reaches shared Core stays from legacy Housekeeping deep link', async ({ page }) => {
  await login(page, RECEPTIONIST_EMAIL)
  await page.goto('/housekeeping')
  await expect(page.getByRole('tab', { name: 'Richieste', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Soggiorni', exact: true })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Gestione', exact: true })).toHaveCount(0)
  await page.goto('/housekeeping/soggiorni')
  await expect(page).toHaveURL(/\/settings\/stays$/)
})

test('unknown deep link still resolves through the authenticated shell', async ({ page }) => {
  await login(page, ORG_ADMIN_EMAIL)
  await page.goto('/not-a-real-route')

  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
  await expect(page).toHaveURL('http://127.0.0.1:5173/')
})

// A real client organization_admin -- not a Platform Admin -- must be
// denied at /admin, and must never see the hotel shell's own "no
// accessible property" state either (that gate is ModuleRuntimeContext's,
// a completely different runtime from PlatformContext -- see
// platform/PlatformContext.tsx). The full authorization matrix (suspended,
// MFA-required, permission-gated RPCs) is covered server-side by
// supabase/tests/075_platform_admin_identity.test.sql and
// 076_platform_admin_readonly_apis.test.sql -- no fixture here holds an
// actual platform_admins row (none is seeded by provision-fixtures.mjs),
// so this test only proves the frontend gate itself wires up correctly,
// not the authorization logic those pgTAP suites already cover in depth.
test('an ordinary client organization_admin is denied access to the Platform Admin console', async ({ page }) => {
  await login(page, ORG_ADMIN_EMAIL)
  await page.goto('/admin')

  await expect(page.getByText('Accesso non autorizzato.')).toBeVisible()
  await expect(page.getByText('Organizzazioni')).toHaveCount(0)
})

test('organization admin manages Core rooms and stays independently of Housekeeping navigation', async ({ page }, testInfo) => {
  const roomNumber = `CORE-E2E-${testInfo.retry}`
  await login(page, ORG_ADMIN_EMAIL)
  // Camere and Soggiorni are tabs of Struttura e Team (/team).
  await page.goto('/team')
  await page.getByRole('tab', { name: 'Camere', exact: true }).click()
  await expect(page).toHaveURL(/\/settings\/rooms$/)
  await expect(page.getByRole('heading', { name: 'Camere', exact: true })).toBeVisible()
  await page.getByLabel('Numero camera').fill(roomNumber)
  await page.getByRole('button', { name: 'Aggiungi camera' }).click()
  await expect(page.getByText(`Camera ${roomNumber}`)).toBeVisible()

  await page.getByRole('tab', { name: 'Soggiorni', exact: true }).click()
  await expect(page).toHaveURL(/\/settings\/stays$/)
  await expect(page.getByRole('button', { name: 'Attiva soggiorno' })).toBeVisible({ timeout: 10000 })
  // Camera is the shared Select (button + listbox), dates/times the shared
  // DatePicker/TimePicker popovers -- relative dates keep the test valid.
  await page.locator('form .select-trigger').first().click()
  await page.getByRole('option', { name: roomNumber, exact: true }).click()
  await page.getByLabel('Cognome ospite').fill('CoreTest')
  await page.getByRole('button', { name: 'Data check-in' }).click()
  await page.getByRole('dialog', { name: 'Data check-in' }).getByRole('button', { name: 'Oggi' }).click()
  await page.getByRole('button', { name: 'Data check-out' }).click()
  const checkOutPicker = page.getByRole('dialog', { name: 'Data check-out' })
  await checkOutPicker.getByRole('button', { name: 'Mese successivo' }).click()
  await checkOutPicker.locator('.ui-date-grid button:not(.is-outside)', { hasText: /^15$/ }).click()
  await page.getByRole('button', { name: 'Attiva soggiorno' }).click()
  await expect(page.getByText(`Camera ${roomNumber} · CoreTest`)).toBeVisible()

  await page.locator('.settings-row').filter({ hasText: `Camera ${roomNumber} · CoreTest` }).getByRole('button', { name: 'Modifica soggiorno di CoreTest' }).click()
  await page.getByLabel('Cognome ospite').fill('CoreUpdated')
  await page.getByRole('button', { name: 'Salva soggiorno' }).click()
  await expect(page.getByText(`Camera ${roomNumber} · CoreUpdated`)).toBeVisible()
  const stayRow = page.locator('.settings-row').filter({ hasText: `Camera ${roomNumber} · CoreUpdated` })
  await expect(stayRow.getByText('PIN ospite: ••••')).toBeVisible()
  await stayRow.getByRole('button', { name: 'Mostra PIN' }).click()
  await expect(stayRow.getByRole('button', { name: 'Nascondi PIN' })).toBeVisible()
  await stayRow.getByRole('button', { name: 'Nascondi PIN' }).click()

  // Extend: new check-out on the 20th of the month after next.
  await stayRow.getByRole('button', { name: 'Estendi' }).click()
  const extendDialog = page.getByRole('dialog', { name: /Estendi il soggiorno/ })
  await extendDialog.getByRole('button', { name: 'Nuova data check-out' }).click()
  const extendPicker = page.getByRole('dialog', { name: 'Nuova data check-out' })
  await extendPicker.getByRole('button', { name: 'Mese successivo' }).click()
  await extendPicker.locator('.ui-date-grid button:not(.is-outside)', { hasText: /^20$/ }).click()
  await extendDialog.getByRole('button', { name: 'Salva' }).click()
  await expect(stayRow.getByText(/\b20\/\d{2}\/\d{4}/)).toBeVisible()

  // Icon button since fca880c: its accessible name is "Annulla soggiorno di <cognome>".
  await stayRow.getByRole('button', { name: /^Annulla soggiorno di / }).click()
  await page.getByRole('button', { name: 'Annulla soggiorno', exact: true }).click()
  await expect(page.getByText(`Camera ${roomNumber} · CoreUpdated`)).toHaveCount(0)
})
