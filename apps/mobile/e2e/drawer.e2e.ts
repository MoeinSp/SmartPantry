/*
 * Settings drawer: opens from the gear and by dragging from the reading-start
 * screen edge (left in English, right in Persian); closes by going back, by
 * dragging it home, and by tapping the scrim. A /settings link opens it too.
 */
import { expect, test, type Page } from '@playwright/test'
import { openAs, signUp } from './support'

/**
 * A finger drag with real touch events (the Pixel 7 context has a touch screen),
 * one move per 60 Hz frame, so the speed is a finger's and not a fling.
 */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
  const cdp = await page.context().newCDPSession(page)
  const start = Date.now() / 1000
  const at = (step: number) => start + step / 60
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from], timestamp: at(0) })
  for (let step = 1; step <= steps; step += 1) {
    const x = from.x + ((to.x - from.x) * step) / steps
    const y = from.y + ((to.y - from.y) * step) / steps
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }], timestamp: at(step) })
  }
  // The finger rests a moment before it lifts.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to], timestamp: at(steps + 6) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: at(steps + 7) })
  await cdp.detach()
}

function drawer(page: Page) {
  return page.getByRole('dialog', { name: /^(Settings|تنظیمات)$/ })
}

test('the gear opens the drawer and Back closes it', async ({ page, request }) => {
  const session = await signUp(request, 'Drawer')
  await openAs(page, session)

  await expect(drawer(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(drawer(page)).toBeVisible()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(drawer(page).getByRole('heading', { name: 'Settings' })).toBeVisible()

  // The browser/Android back button goes back in history, which closes the drawer first.
  await page.goBack()
  await expect(drawer(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible()
})

test('dragging from the left edge opens the drawer (English) and dragging back closes it', async ({ page, request }) => {
  const session = await signUp(request, 'Drawer')
  await openAs(page, session, '/')
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Fridge' }).click()
  await expect(page).toHaveURL(/\/pantry$/)

  const viewport = page.viewportSize()!
  await drag(page, { x: 6, y: 400 }, { x: viewport.width * 0.75, y: 410 })
  await expect(drawer(page)).toBeVisible()
  await expect(page).toHaveURL(/\/settings$/)

  // Drag it back toward the edge it came from.
  await drag(page, { x: viewport.width * 0.6, y: 500 }, { x: 10, y: 505 })
  await expect(drawer(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/pantry$/)
})

test('a vertical move on the edge does not open the drawer', async ({ page, request }) => {
  const session = await signUp(request, 'Drawer')
  await openAs(page, session)
  await drag(page, { x: 6, y: 300 }, { x: 10, y: 600 })
  await expect(drawer(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
})

test('a short drag springs back closed', async ({ page, request }) => {
  const session = await signUp(request, 'Drawer')
  await openAs(page, session)
  await drag(page, { x: 6, y: 400 }, { x: 70, y: 402 }, 8)
  await expect(drawer(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
})

test('tapping the scrim closes it, and /settings opens it on a cold start', async ({ page, request }) => {
  const session = await signUp(request, 'Drawer')
  await openAs(page, session, '/settings')
  await expect(drawer(page)).toBeVisible()

  const viewport = page.viewportSize()!
  // The scrim is the strip of screen the panel does not cover (the right side in English).
  await page.touchscreen.tap(viewport.width - 12, viewport.height / 2)
  await expect(drawer(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
})

test('household opens from the drawer and Back returns to the drawer', async ({ page, request }) => {
  const session = await signUp(request, 'Drawer')
  await openAs(page, session)
  await page.getByRole('button', { name: 'Settings' }).click()
  await drawer(page).getByRole('button', { name: /Members, invites/ }).click()
  await expect(page).toHaveURL(/\/settings\/household$/)
  await expect(drawer(page)).toHaveCount(0)

  await page.goBack()
  await expect(drawer(page)).toBeVisible()
})

test('in Persian the drawer comes from the right edge', async ({ page, request }) => {
  const session = await signUp(request, 'Drawer')
  const prefs = { language: 'fa', digits: 'latn', motion: 'reduce', onboarded: true }
  // The server copy wins on first sync, so it has to say Persian too.
  await page.request.fetch('/api/identity/prefs', {
    method: 'PATCH',
    data: { base_version: 1, changes: { language: 'fa' }, device: 'e2e' },
    headers: { Authorization: `Bearer ${session.access_token}` },
  })
  await page.addInitScript(
    ({ token, prefs }) => {
      if (sessionStorage.getItem('e2e.seeded')) return
      sessionStorage.setItem('e2e.seeded', '1')
      localStorage.setItem('smartpantry.token', token)
      localStorage.setItem('smartpantry.prefs', JSON.stringify(prefs))
    },
    { token: session.access_token, prefs },
  )
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')

  const viewport = page.viewportSize()!
  // The left edge does nothing in RTL…
  await drag(page, { x: 6, y: 400 }, { x: viewport.width * 0.75, y: 400 })
  await expect(drawer(page)).toHaveCount(0)
  // …the right edge opens it.
  await drag(page, { x: viewport.width - 6, y: 400 }, { x: viewport.width * 0.25, y: 400 })
  await expect(drawer(page)).toBeVisible()
  await expect(page).toHaveURL(/\/settings$/)
})
