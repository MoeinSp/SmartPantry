import { expect, test } from '@playwright/test'

import { call, ING, isoDay, openAs, restock, signUp, stockOf } from './support'

type Movement = { ingredient_id: number; delta_qty: string; reason: string }
type Waste = { lines: { ingredient_id: number; quantity: string }[] }

test('add a batch, throw the soonest one away, and the ledger still matches the stock', async ({ page, request }) => {
  const me = await signUp(request)
  await restock(request, me, [{ ingredient_id: ING.onion, qty: '3', expires_on: isoDay(20) }])

  await openAs(page, me, `/pantry/items/${ING.onion}`)
  const batches = page.locator('.batch-row')
  await expect(batches).toHaveCount(1)

  // A second batch that runs out sooner.
  await page.getByRole('button', { name: 'Add batch' }).click()
  await page.getByLabel(/^Quantity/).fill('5')
  await page.getByLabel('Expiry date').fill(isoDay(2))
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Added to stock', { exact: true })).toBeVisible()
  await expect(batches).toHaveCount(2)
  expect(await stockOf(request, me, ING.onion)).toBe(8)

  // FEFO order: the batch that expires first is listed first.
  await expect(batches.first()).toContainText('5')
  await batches.first().getByRole('button', { name: 'Discard' }).click()
  await page.getByLabel('Reason (optional)').fill('went soft')
  await page.getByRole('button', { name: 'Record waste' }).click()
  await expect(page.getByText('Waste recorded')).toBeVisible()
  await expect(batches).toHaveCount(1)

  expect(await stockOf(request, me, ING.onion)).toBe(3)
  const waste = await call<Waste>(request, me, 'GET', '/api/pantry/waste')
  expect(Number(waste.lines.find((line) => line.ingredient_id === ING.onion)?.quantity)).toBe(5)

  // Invariant: every movement in the ledger adds up to what is on the shelf.
  const ledger = await call<Movement[]>(request, me, 'GET', `/api/pantry/transactions?limit=200`)
  const sum = ledger.filter((row) => row.ingredient_id === ING.onion).reduce((total, row) => total + Number(row.delta_qty), 0)
  expect(sum).toBe(3)
})
