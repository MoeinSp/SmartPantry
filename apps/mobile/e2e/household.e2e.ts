import { expect, test } from '@playwright/test'

import { call, ING, openAs, signUp, stockOf } from './support'

type Invite = { code: string; join_path: string }
type Household = { household_id: number; members: { display_name: string; role: string }[] }

test('two phones in one household: join by link, and a change on one shows on the other within 2 s', async ({ browser, request }) => {
  const owner = await signUp(request, 'Sara')
  const member = await signUp(request, 'Ali')
  await call(request, owner, 'POST', '/api/household', { name: 'E2E home' })
  const invite = await call<Invite>(request, owner, 'POST', '/api/household/invites', { role: 'member', days: 1, max_uses: 1 })

  const ownerPhone = await browser.newContext()
  const memberPhone = await browser.newContext()
  try {
    // The member opens the invite link: the code is filled in and previewed.
    const memberPage = await memberPhone.newPage()
    await openAs(memberPage, member, invite.join_path)
    await expect(memberPage.getByLabel('Invite code')).toHaveValue(invite.code)
    await expect(memberPage.getByText('“E2E home”')).toBeVisible()
    await memberPage.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(memberPage.getByRole('button', { name: 'Leave household' })).toBeVisible()

    const { household: home } = await call<{ household: Household }>(request, owner, 'GET', '/api/household')
    expect(home.members.map((m) => m.display_name).sort()).toEqual(['Ali', 'Sara'])

    // The owner watches the pantry with the live stream open.
    const ownerPage = await ownerPhone.newPage()
    const stream = ownerPage.waitForResponse((response) => response.url().includes('/api/household/stream'))
    await openAs(ownerPage, owner, '/pantry')
    await stream
    await expect(ownerPage.getByText('Your pantry is empty')).toBeVisible()

    // The member adds tomatoes from their own phone.
    await memberPage.goto(`/pantry/items/${ING.tomato}`)
    await memberPage.getByRole('button', { name: 'Add batch' }).click()
    await memberPage.getByLabel(/^Quantity/).fill('6')
    await memberPage.getByRole('button', { name: 'Save' }).click()
    await expect(memberPage.getByText('Added to stock', { exact: true })).toBeVisible()

    // Only the screen on show: the other tabs stay mounted (hidden) and mention tomatoes in recipe names.
    await expect(ownerPage.locator('.stage:not([data-inactive])').getByText('گوجه فرنگی')).toBeVisible({ timeout: 2_000 })
    expect(await stockOf(request, owner, ING.tomato)).toBe(6)
  } finally {
    await ownerPhone.close()
    await memberPhone.close()
  }
})
