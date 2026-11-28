/*
 * Tab-switch timing on a throttled, touch-emulating phone.
 *
 *   1. API on 127.0.0.1:8000 (memory repository: REPOSITORY=memory)
 *   2. npm run build && npx vite preview --port 4173
 *   3. node scripts/perf-tabs.mjs [cpuRate=6] [rounds=5]
 *
 * Signs in as the demo account (password read from the API source), opens the
 * built app on a Pixel 7 viewport, then taps the four tabs in turn with CDP
 * touch events under Emulation.setCPUThrottlingRate. For each switch it records
 *   - input → next paint (Event Timing API, the INP number) for the tap,
 *   - input → destination heading visible and painted (polled every frame),
 *   - input → enter animation finished ("settled"),
 *   - the longest animation frame during the switch.
 * The first visit to each tab is reported separately from the warm ones.
 */
import { readFileSync } from 'node:fs'
import { chromium, devices } from '@playwright/test'

const rate = Number(process.argv[2] ?? 6)
const rounds = Number(process.argv[3] ?? 5)
const base = process.env.PERF_URL ?? 'http://127.0.0.1:4173'
const api = process.env.PERF_API ?? 'http://127.0.0.1:8000'

const source = readFileSync(new URL('../../api/app/shared/users.py', import.meta.url), 'utf8')
const secret = /DEMO_PASSWORD\s*=\s*"([^"]+)"/.exec(source)?.[1]
if (!secret) throw new Error('DEMO_PASSWORD not found')

const login = await fetch(`${api}/api/identity/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'demo@smartpantry.local', password: secret }),
})
if (!login.ok) throw new Error(`login ${login.status}`)
const session = await login.json()

const browser = await chromium.launch()
const context = await browser.newContext({ ...devices['Pixel 7'] })
const page = await context.newPage()
await page.addInitScript(
  ({ token, refresh }) => {
    if (sessionStorage.getItem('perf.seeded')) return
    sessionStorage.setItem('perf.seeded', '1')
    localStorage.setItem('smartpantry.token', token)
    if (refresh) localStorage.setItem('smartpantry.refresh', refresh)
    localStorage.setItem('smartpantry.prefs', JSON.stringify({ language: 'en', digits: 'latn', onboarded: true }))
  },
  { token: session.access_token, refresh: session.refresh_token },
)
await page.addInitScript(() => {
  const w = window
  w.__events = []
  w.__frames = []
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) w.__events.push({ name: entry.name, start: entry.startTime, duration: entry.duration })
  }).observe({ type: 'event', durationThreshold: 16, buffered: true })
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) w.__frames.push({ start: entry.startTime, duration: entry.duration })
    }).observe({ type: 'long-animation-frame', buffered: true })
  } catch {
    /* not supported */
  }
})

const cdp = await context.newCDPSession(page)
await page.goto(base)
await page.locator('nav.tabbar').waitFor()
// Let preloading and the first data loads finish before throttling.
await page.waitForTimeout(2500)
await cdp.send('Emulation.setCPUThrottlingRate', { rate })

// Tabs by position (home, fridge, recipes, shopping), so the UI language does not matter.
const tabs = [
  { name: 'Fridge', index: 1 },
  { name: 'Recipes', index: 2 },
  { name: 'Shopping', index: 3 },
  { name: 'Home', index: 0 },
]

async function tapTab(index) {
  const box = await page.locator('nav.tabbar button').nth(index).boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.evaluate(() => {
    window.__t0 = performance.now()
  })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

async function waitVisible(tab) {
  return page.evaluate(
    ({ index }) =>
      new Promise((resolve) => {
        const t0 = window.__t0
        const visible = () => {
          const current = document.querySelectorAll('nav.tabbar button')[index]
          if (!current || current.getAttribute('aria-current') !== 'page') return false
          // The destination screen is shown, with its heading laid out.
          const stages = [...document.querySelectorAll('.stage')].filter((el) => el.offsetParent !== null && !el.hidden)
          return stages.some((stage) => {
            const h1 = stage.querySelector('h1')
            return Boolean(h1 && h1.getBoundingClientRect().height > 0)
          })
        }
        const tick = () => {
          if (visible()) {
            // The frame after this one is the first painted with the content.
            requestAnimationFrame(() => {
              const shown = performance.now() - t0
              // Then until the enter animation (if any) has finished.
              const settle = () => {
                // Only finite animations count; spinners and ambient loops never finish.
                const running = document
                  .getAnimations()
                  .filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
                const fading = [...document.querySelectorAll('.stage')].some((el) => /opacity: 0\./.test(el.getAttribute('style') ?? ''))
                if ((running.length === 0 && !fading) || performance.now() - t0 > 3000) {
                  resolve({ shown, settled: performance.now() - t0 })
                } else requestAnimationFrame(settle)
              }
              settle()
            })
            return
          }
          if (performance.now() - t0 > 10000) return resolve({ shown: NaN, settled: NaN })
          requestAnimationFrame(tick)
        }
        tick()
      }),
    tab,
  )
}

const results = []
for (let round = 0; round < rounds; round += 1) {
  for (const tab of tabs) {
    await page.evaluate(() => {
      window.__events.length = 0
      window.__frames.length = 0
    })
    await tapTab(tab.index)
    const { shown: visible, settled } = await waitVisible({ index: tab.index })
    await page.waitForTimeout(400)
    const { events, frames } = await page.evaluate(() => ({ events: window.__events, frames: window.__frames }))
    const inp = Math.max(0, ...events.filter((e) => ['pointerdown', 'pointerup', 'click', 'touchstart', 'touchend'].includes(e.name)).map((e) => e.duration))
    const loaf = Math.max(0, ...frames.map((f) => f.duration))
    results.push({ round, tab: tab.name, visible, settled, inp, loaf })
  }
}

await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
await browser.close()

const median = (values) => {
  const sorted = [...values].filter((v) => !Number.isNaN(v)).sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : NaN
}
const first = results.filter((r) => r.round === 0)
const warm = results.filter((r) => r.round > 0)
const fmt = (n) => `${Math.round(n)} ms`
console.log(`CPU ${rate}x, ${rounds} rounds, Pixel 7 touch`)
console.log('tab        first-visible  warm-visible(med)  warm-settled(med)  warm-INP(med)  warm-longest-frame(med)')
for (const tab of tabs) {
  const f = first.find((r) => r.tab === tab.name)
  const w = warm.filter((r) => r.tab === tab.name)
  console.log(
    `${tab.name.padEnd(10)} ${fmt(f.visible).padStart(13)}  ${fmt(median(w.map((r) => r.visible))).padStart(17)}  ${fmt(median(w.map((r) => r.settled))).padStart(17)}  ${fmt(median(w.map((r) => r.inp))).padStart(13)}  ${fmt(median(w.map((r) => r.loaf))).padStart(23)}`,
  )
}
console.log(
  `ALL warm: visible ${fmt(median(warm.map((r) => r.visible)))}, settled ${fmt(median(warm.map((r) => r.settled)))}, INP ${fmt(median(warm.map((r) => r.inp)))}, longest frame ${fmt(median(warm.map((r) => r.loaf)))}`,
)
