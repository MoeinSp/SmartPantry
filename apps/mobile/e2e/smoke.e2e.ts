import { expect, test } from '@playwright/test'

test('a new user can register and gets past the sign-in gate', async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`
  await page.goto('/')

  // Second tab is register; its label contains a half-space, so match by position.
  await page.getByRole('tablist').getByRole('tab').nth(1).click()
  await page.locator('input[autocomplete="name"]').fill('تست')
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[autocomplete="new-password"]').fill('e2e-password-123')
  await page.getByRole('button', { name: 'ساختن حساب' }).click()

  await expect(page.locator('form.gate-sheet')).toHaveCount(0, { timeout: 15_000 })
  const token = await page.evaluate(() => localStorage.getItem('smartpantry.token'))
  expect(token).toBeTruthy()
})

test('a wrong password keeps the user on the gate with an error', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type="email"]').fill('nobody@example.com')
  await page.locator('input[autocomplete="current-password"]').fill('not-the-password')
  await page.getByRole('button', { name: 'ورود به آشپزخانه' }).click()

  await expect(page.locator('form.gate-sheet')).toBeVisible()
  const token = await page.evaluate(() => localStorage.getItem('smartpantry.token'))
  expect(token).toBeNull()
})
