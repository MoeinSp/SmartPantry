import { expect, test } from '@playwright/test'

import { call, ING, openAs, signUp, stockOf } from './support'

type Month = { month: string; total: string }
type Purchase = { total: string; items: unknown[] }

test('low stock → list → check out → pantry → spending, with nothing typed twice', async ({ page, request }) => {
  const me = await signUp(request)
  // Rice is below its threshold, so it is a shortage.
  await call(request, me, 'PUT', `/api/pantry/stocks/${ING.rice}`, { quantity: '100', min_threshold: '500' })

  await openAs(page, me, '/shopping')
  await page.getByRole('button', { name: 'Fill from low stock' }).click()

  const rice = page.getByRole('checkbox', { name: 'برنج' })
  await expect(rice).toBeVisible()
  await expect(page.locator('.sh-item', { has: rice })).toContainText('auto')
  await rice.click()
  await expect(rice).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('button', { name: /^Check out/ }).click()
  const row = page.locator('.sh-checkout li', { hasText: 'برنج' })
  await row.getByLabel(/^Amount/).fill('1000')
  await row.getByLabel('Unit price').fill('120')
  await expect(row.getByLabel('To pantry')).toBeChecked()
  await expect(page.locator('.sh-total')).toContainText('120,000')
  await page.getByRole('button', { name: 'Save and move to pantry' }).click()
  await expect(page.getByText(/^Purchase saved/)).toBeVisible()

  // The bought line leaves the list, and the rice is on the shelf.
  await expect(rice).toHaveCount(0)
  expect(await stockOf(request, me, ING.rice)).toBe(1100)

  const purchases = await call<Purchase[]>(request, me, 'GET', '/api/shopping/purchases')
  expect(purchases).toHaveLength(1)
  expect(Number(purchases[0].total)).toBe(120_000)

  const spending = await call<Month[]>(request, me, 'GET', '/api/shopping/spending?months=1')
  expect(spending.reduce((sum, month) => sum + Number(month.total), 0)).toBe(120_000)

  // The price paid becomes the price history the next shop starts from.
  const history = await call<{ latest: string | null }>(request, me, 'GET', `/api/shopping/prices/${ING.rice}/history`)
  expect(Number(history.latest)).toBe(120)
})
