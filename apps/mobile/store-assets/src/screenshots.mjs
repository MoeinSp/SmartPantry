// Store screenshots (1080×1920) of the running app with the demo account.
// Needs the API on :8000 (memory repo, demo data) and vite on BASE (default :5180).
// node store-assets/src/screenshots.mjs
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.BASE ?? 'http://localhost:5180'
const API = process.env.API ?? 'http://localhost:8000'
const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const out = join(here, '..', 'screenshots')
mkdirSync(out, { recursive: true })

const login = await fetch(`${API}/api/identity/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'demo@smartpantry.local', password: 'demo-pantry' }),
}).then((r) => r.json())
const auth = { authorization: `Bearer ${login.access_token}`, 'content-type': 'application/json' }
const call = (path, body, method = 'POST') => fetch(`${API}${path}`, { method, headers: auth, body: JSON.stringify(body) }).then((r) => r.json())

// A shopping list worth showing.
const lists = await fetch(`${API}/api/shopping/lists`, { headers: auth }).then((r) => r.json())
const list = lists.find((row) => row.is_default)
const catalog = await fetch(`${API}/api/catalog/ingredients`, { headers: auth }).then((r) => r.json())
const items = Array.isArray(catalog) ? catalog : catalog.items ?? []
for (const key of ['تخم', 'برنج', 'شیر', 'گوجه', 'پیاز', 'مرغ']) {
  const hit = items.find((row) => row.name_fa.startsWith(key))
  if (hit) await call(`/api/shopping/lists/${list.list_id}/items`, { ingredient_id: hit.ingredient_id, qty: hit.unit === 'g' ? '1000' : '2' })
}

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, locale: 'fa-IR', isMobile: true, hasTouch: true })
await context.addInitScript(([token, refresh]) => {
  localStorage.setItem('smartpantry.token', token)
  if (refresh) localStorage.setItem('smartpantry.refresh', refresh)
  const prefs = JSON.parse(localStorage.getItem('smartpantry.prefs') ?? '{}')
  localStorage.setItem('smartpantry.prefs', JSON.stringify({ ...prefs, onboarded: true, theme: 'light' }))
  // The demo account is an admin on the local server; store users never see that button.
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style')
    style.textContent = 'button[aria-label="پنل مدیریت"]{display:none!important}'
    document.head.append(style)
  })
  navigator.geolocation.getCurrentPosition = (ok) => setTimeout(() => ok({ coords: { latitude: 35.7219, longitude: 51.3347, accuracy: 30 } }), 50)
}, [login.access_token, login.refresh_token])
const page = await context.newPage()

async function shot(name, path, before) {
  await page.goto(BASE + path)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(900)
  if (before) await before()
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(out, `${name}.png`) })
  console.log('shot', name)
}

await shot('01-home', '/')
await shot('02-pantry', '/pantry', async () => {
  await page.locator('.stock-list').scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, -120)
})
await shot('03-recipes', '/recipes')
await shot('04-recipe', '/recipes', async () => {
  await page.getByText('پیشنهاد امروز').click()
  await page.waitForTimeout(900)
})
await shot('05-shopping', '/shopping')
await shot('06-nearby', '/shopping', async () => {
  await page.getByRole('button', { name: 'فروشگاه‌ها', exact: true }).click()
  await page.getByRole('button', { name: 'پیدا کردن با موقعیت من' }).click()
  await page.getByText('OpenStreetMap').waitFor({ timeout: 15000 })
  await page.locator('.sh-nearby').scrollIntoViewIfNeeded()
})
await shot('07-planner', '/planner', async () => {
  await page.getByRole('button', { name: 'چیدن خودکار' }).click()
  await page.locator('.sheet button.btn-accent, [role="dialog"] button.btn-accent').last().click()
  await page.waitForTimeout(1200)
  await page.locator('.toast button').first().click().catch(() => {})
  await page.waitForTimeout(600)
})
await shot('08-assistant', '/assistant', async () => {
  await page.getByRole('button', { name: /با این موجودی/ }).click()
  await page.waitForTimeout(2500)
})
await browser.close()
