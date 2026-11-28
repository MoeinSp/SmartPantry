import { expect, test } from '@playwright/test'

import { ING, openAs, restock, signUp, stockOf } from './support'

test('build a personal recipe for 2, cook it for 4, and the pantry drops by the scaled amounts', async ({ page, request }) => {
  const me = await signUp(request)
  await restock(request, me, [
    { ingredient_id: ING.lentil, qty: '1000' },
    { ingredient_id: ING.onion, qty: '5' },
  ])

  await openAs(page, me, '/recipes/new')
  await page.getByLabel('Recipe name').fill('E2E lentil soup')
  // The form starts at 2 servings; the amounts below are for 2.
  await expect(page.getByRole('group', { name: 'Number of servings' })).toContainText('2')

  const lines = page.locator('.rx-lines > li')
  await lines.nth(0).locator('select').selectOption(String(ING.lentil))
  await lines.nth(0).getByLabel(/^Quantity/).fill('100')
  await page.getByRole('button', { name: 'Another ingredient' }).click()
  await lines.nth(1).locator('select').selectOption(String(ING.onion))
  await lines.nth(1).getByLabel(/^Quantity/).fill('1')
  await page.getByLabel('What to do').fill('Simmer the lentils with the onion.')
  await page.getByRole('button', { name: 'Create recipe' }).click()

  // Saving opens the recipe.
  await expect(page.getByRole('heading', { name: 'E2E lentil soup' })).toBeVisible()
  await expect(page).toHaveURL(/\/recipes\/\d+$/)

  const increase = page.getByRole('button', { name: 'Increase Number of servings' })
  await increase.click()
  await increase.click()
  await expect(page.getByText('Amounts are scaled from a 2-serving recipe.')).toBeVisible()

  await page.getByRole('button', { name: 'Cook for 4' }).click()
  // The preview shows what leaves the pantry before anything changes.
  const preview = page.locator('.rx-preview')
  await expect(preview).toContainText('1,000 → 800')
  await expect(preview).toContainText('5 → 3')
  expect(await stockOf(request, me, ING.lentil)).toBe(1000)

  await page.getByRole('button', { name: 'Cook it' }).click()
  await expect(page.getByText('“E2E lentil soup” cooked; stock updated.')).toBeVisible()

  expect(await stockOf(request, me, ING.lentil)).toBe(800)
  expect(await stockOf(request, me, ING.onion)).toBe(3)
})
