import { expect, test } from '@playwright/test'

// The gate opens on sign-in by texted code; these use email and password.
async function usePassword(page: import('@playwright/test').Page) {
  await page.goto('/login')
  await page.locator('.gate-method button').nth(1).click()
}

test('a new user can register and gets past the sign-in gate', async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`
  await usePassword(page)

  // The link under the form switches to register.
  await page.locator('.gate-switch:not(.gate-about):not(.gate-forgot) button').click()
  await page.locator('input[autocomplete="name"]').fill('تست')
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[autocomplete="new-password"]').fill('e2e-password-123')
  // Without accepting the privacy policy the account is not made.
  await page.locator('button.gate-submit').click()
  await expect(page.locator('form.gate-sheet')).toHaveCount(1)
  await page.locator('.gate-consent input').check()
  await page.locator('button.gate-submit').click()

  await expect(page.locator('form.gate-sheet')).toHaveCount(0, { timeout: 15_000 })
  const token = await page.evaluate(() => localStorage.getItem('smartpantry.token'))
  expect(token).toBeTruthy()
})

test('a wrong password keeps the user on the gate with an error', async ({ page }) => {
  await usePassword(page)
  await page.locator('input[autocomplete="username"]').fill('nobody@example.com')
  await page.locator('input[autocomplete="current-password"]').fill('not-the-password')
  await page.locator('button.gate-submit').click()

  await expect(page.locator('form.gate-sheet')).toBeVisible()
  const token = await page.evaluate(() => localStorage.getItem('smartpantry.token'))
  expect(token).toBeNull()
})

test('a mobile number gets a code step, and a wrong code is refused', async ({ page }) => {
  await page.goto('/login')
  // Each run uses its own number so the resend wait never carries over.
  const number = `0912${String(Date.now()).slice(-7)}`
  await page.locator('input[type="tel"]').fill(number)
  await page.locator('button.gate-submit').click()

  const code = page.locator('input[autocomplete="one-time-code"]')
  await expect(code).toBeVisible()
  await code.fill('00000')
  await page.locator('button.gate-submit').click()
  await expect(page.locator('form.gate-sheet .status, form.gate-sheet [role="status"], form.gate-sheet [role="alert"]').first()).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('smartpantry.token'))).toBeNull()
})

test('a signed-out visitor sees the public page first, and its button opens sign-in', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.landing h1')).toBeVisible()
  await expect(page.locator('.landing-feature')).toHaveCount(7)
  await expect(page.locator('form.gate-sheet')).toHaveCount(0)
  await page.locator('.landing-nav .landing-btn').click()
  await expect(page.locator('form.gate-sheet')).toBeVisible()
  // And back to the public page from the form.
  await page.locator('.gate-about button').click()
  await expect(page.locator('.landing h1')).toBeVisible()
})
