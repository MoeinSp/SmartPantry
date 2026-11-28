/*
 * Screenshots of every screen, light and dark, on a Pixel 7 viewport.
 *
 *   API on 127.0.0.1:8000 (REPOSITORY=memory), app on PERF_URL (default the
 *   vite preview on 4173), then:  node scripts/screenshots.mjs [outDir] [lang]
 *
 * Signs in as the demo account (password read from the API source).
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, devices } from '@playwright/test'

const out = process.argv[2] ?? 'screenshots-redesign'
const lang = process.argv[3] ?? 'fa'
const base = process.env.PERF_URL ?? 'http://127.0.0.1:4173'
const api = process.env.PERF_API ?? 'http://127.0.0.1:8000'
mkdirSync(out, { recursive: true })

const source = readFileSync(new URL('../../api/app/shared/users.py', import.meta.url), 'utf8')
const secret = /DEMO_PASSWORD\s*=\s*"([^"]+)"/.exec(source)?.[1]
const login = await fetch(`${api}/api/identity/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'demo@smartpantry.local', password: secret }),
})
const session = await login.json()
const auth = { Authorization: `Bearer ${session.access_token}` }
const get = async (path) => (await fetch(`${api}${path}`, { headers: auth })).json()
const stocks = await get('/api/pantry/stocks')
const recipes = await get('/api/recipes')
const stockId = (stocks.items ?? stocks)[0]?.stock_id ?? (stocks.items ?? stocks)[0]?.id ?? 1
const recipeId = (recipes.items ?? recipes)[0]?.recipe_id ?? 1

const browser = await chromium.launch()

async function shoot(theme, prefsExtra = {}) {
  const context = await browser.newContext({ ...devices['Pixel 7'] })
  const page = await context.newPage()
  const prefs = { language: lang, digits: lang === 'fa' ? 'fa' : 'latn', onboarded: true, theme, motion: 'reduce', ...prefsExtra }
  await page.addInitScript(
    ({ token, refresh, prefs }) => {
      localStorage.setItem('smartpantry.token', token)
      if (refresh) localStorage.setItem('smartpantry.refresh', refresh)
      localStorage.setItem('smartpantry.prefs', JSON.stringify(prefs))
      localStorage.setItem('smartpantry.prefs.sync', JSON.stringify({ version: 999999, pending: prefs }))
    },
    { token: session.access_token, refresh: session.refresh_token, prefs },
  )
  const tag = `${theme}${prefsExtra.style ? '-' + prefsExtra.style : ''}`
  const snap = async (name) => {
    await page.waitForTimeout(450)
    await page.screenshot({ path: join(out, `${tag}-${name}.png`) })
  }
  // The build uses relative asset paths (for Capacitor), so deep paths are
  // opened from inside the app rather than loaded cold.
  await page.goto(base + '/')
  await page.locator('nav.tabbar').waitFor({ timeout: 15000 }).catch(() => {})
  const go = async (path, name, after) => {
    await page.keyboard.press('Escape').catch(() => {})
    await page.evaluate((target) => {
      window.history.pushState({ usr: null, key: String(Math.random()), idx: (window.history.state?.idx ?? 0) + 1 }, '', target)
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    }, path)
    await page.waitForLoadState('networkidle').catch(() => {})
    if (after) await after().catch((error) => console.log(name, String(error).slice(0, 120)))
    await snap(name)
  }
  await go('/', 'home')
  await go('/', 'home-scrolled', () => page.locator('.screen').evaluate((el) => el.scrollTo(0, 700)))
  await go('/pantry', 'pantry')
  await go(`/pantry/items/${stockId}`, 'pantry-item')
  await go('/pantry/catalog', 'pantry-catalog')
  await go('/pantry/history', 'pantry-history')
  await go('/pantry/locations', 'pantry-locations')
  await go('/recipes', 'recipes')
  await go(`/recipes/${recipeId}`, 'recipe-detail')
  await go(`/recipes/${recipeId}/edit`, 'recipe-edit')
  await go(`/recipes/${recipeId}/cook`, 'recipe-cook')
  await go('/shopping', 'shopping')
  await go('/shopping', 'shopping-scrolled', () => page.locator('.screen').evaluate((el) => el.scrollTo(0, 900)))
  await go('/planner', 'planner')
  await go('/assistant', 'assistant')
  await go('/settings', 'settings-drawer')
  await go('/settings', 'settings-drawer-scrolled', () => page.locator('.drawer-panel').evaluate((el) => el.scrollTo(0, 900)))
  await go('/settings/household', 'household')
  await go('/', 'search-sheet', async () => {
    await page.getByRole('button', { name: lang === 'fa' ? 'جستجو' : 'Search' }).first().click()
  })
  await go('/settings/gallery', 'gallery')
  await go('/settings/gallery', 'gallery-scrolled', () => page.locator('.screen').evaluate((el) => el.scrollTo(0, 1400)))
  await context.close()

  // Signed out and the first-run tour.
  const gate = await browser.newContext({ ...devices['Pixel 7'] })
  const gatePage = await gate.newPage()
  await gatePage.addInitScript((prefs) => localStorage.setItem('smartpantry.prefs', JSON.stringify(prefs)), { ...prefs })
  await gatePage.goto(base)
  await gatePage.waitForTimeout(800)
  await gatePage.screenshot({ path: join(out, `${tag}-gate.png`) })
  await gate.close()

  // A brand-new account, so the server has no prefs that would skip the tour.
  const fresh = await (
    await fetch(`${api}/api/identity/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `shots-${Date.now()}-${theme}@example.com`, password: 'shots-password-123', display_name: 'مهمان' }),
    })
  ).json()
  const tour = await browser.newContext({ ...devices['Pixel 7'] })
  const tourPage = await tour.newPage()
  await tourPage.addInitScript(
    ({ token, prefs }) => {
      localStorage.setItem('smartpantry.token', token)
      localStorage.setItem('smartpantry.prefs', JSON.stringify(prefs))
    },
    { token: fresh.access_token, prefs: { ...prefs, onboarded: false } },
  )
  await tourPage.goto(base)
  await tourPage.waitForTimeout(1200)
  await tourPage.screenshot({ path: join(out, `${tag}-onboarding.png`) })
  await tour.close()
}

const which = process.env.SHOTS ?? 'light,dark'
for (const theme of which.split(',')) await shoot(theme)
if (process.env.SHOTS_BLOOM) await shoot('light', { style: 'bloom' })
await browser.close()
console.log('saved to', out)
