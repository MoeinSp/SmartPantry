import { expect, test, type Page } from '@playwright/test'

import { call, openAs, signUp } from './support'

type Week = { meal_count: number }
type List = { list_id: number; kind: string; open_count: number }

async function ask(page: Page, text: string) {
  await page.getByLabel('Message the assistant').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}

// No LLM key in CI, so this runs on the offline rule model; the confirm flow is the same.
test('the assistant plans the week and builds its shopping list, each only after Approve', async ({ page, request }) => {
  // A brand-new account with an empty pantry, which is where planning used to fail.
  const me = await signUp(request)
  await openAs(page, me, '/assistant')

  await ask(page, 'برای هفته برنامهٔ غذایی بچین')
  const plan = page.locator('.as-proposal').first()
  await expect(plan).toHaveAttribute('data-status', 'pending')
  // A proposal alone changes nothing.
  expect((await call<Week>(request, me, 'GET', '/api/planner/week')).meal_count).toBe(0)

  await plan.getByRole('button', { name: 'Approve' }).click()
  await expect(plan).toHaveAttribute('data-status', 'done')
  await expect(plan.getByRole('button', { name: 'View plan' })).toBeVisible()
  expect((await call<Week>(request, me, 'GET', '/api/planner/week')).meal_count).toBeGreaterThan(0)

  const listsBefore = await call<List[]>(request, me, 'GET', '/api/shopping/lists')
  await ask(page, 'از برنامهٔ هفته لیست خرید بساز')
  const shop = page.locator('.as-proposal').nth(1)
  await expect(shop).toHaveAttribute('data-status', 'pending')

  // Saying no leaves the lists alone and the card closed.
  await shop.getByRole('button', { name: 'No' }).click()
  await expect(shop).not.toHaveAttribute('data-status', 'pending')
  expect(await call<List[]>(request, me, 'GET', '/api/shopping/lists')).toEqual(listsBefore)

  await ask(page, 'از برنامهٔ هفته لیست خرید بساز')
  const again = page.locator('.as-proposal').nth(2)
  await again.getByRole('button', { name: 'Approve' }).click()
  await expect(again).toHaveAttribute('data-status', 'done')

  await again.getByRole('button', { name: 'View shopping list' }).click()
  await expect(page).toHaveURL(/\/shopping/)
  const weekly = (await call<List[]>(request, me, 'GET', '/api/shopping/lists')).find((list) => list.kind === 'weekly')
  expect(weekly?.open_count).toBeGreaterThan(0)
})
