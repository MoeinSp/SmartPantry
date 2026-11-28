/*
 * Shared setup for the scenario tests. Each test signs up its own user through
 * the API (the memory repository keeps users apart), seeds what the scenario
 * needs through the API too, and then drives the screen under test.
 *
 * The UI runs in English with Latin digits, so selectors read like the screen
 * and numbers can be compared as text. The assistant and catalog names stay
 * Persian, since that is the data.
 */
import { expect, type APIRequestContext, type Page } from '@playwright/test'

export type Session = {
  user_id: number
  email: string
  display_name: string
  access_token: string
  refresh_token: string | null
}

/** UI prefs every scenario runs with. */
const uiPrefs = { language: 'en', digits: 'latn', motion: 'reduce', onboarded: true }

let counter = 0

export async function signUp(request: APIRequestContext, name = 'E2E'): Promise<Session> {
  counter += 1
  const email = `e2e-${Date.now()}-${process.pid}-${counter}@example.com`
  const response = await request.post('/api/identity/register', {
    data: { email, password: 'e2e-password-123', display_name: name },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  const session = (await response.json()) as Session
  // The server copy wins on first sync, so it has to say English too.
  await call(request, session, 'PATCH', '/api/identity/prefs', { base_version: 0, changes: uiPrefs, device: 'e2e' })
  return session
}

/** An authenticated JSON call; fails the test on a non-2xx answer. */
export async function call<T = unknown>(
  request: APIRequestContext,
  session: Session,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  data?: unknown,
): Promise<T> {
  const response = await request.fetch(path, {
    method,
    data,
    headers: { Authorization: `Bearer ${session.access_token}` },
  })
  const body = await response.text()
  expect(response.ok(), `${method} ${path} → ${response.status()} ${body}`).toBeTruthy()
  return (body ? JSON.parse(body) : null) as T
}

/** Put the session and UI prefs in storage before the app boots. */
export async function openAs(page: Page, session: Session, path = '/'): Promise<void> {
  await page.addInitScript(
    ({ token, refresh, prefs }) => {
      // Only on the first load: a reload in the test must keep what the app wrote.
      if (sessionStorage.getItem('e2e.seeded')) return
      sessionStorage.setItem('e2e.seeded', '1')
      localStorage.setItem('smartpantry.token', token)
      if (refresh) localStorage.setItem('smartpantry.refresh', refresh)
      localStorage.setItem('smartpantry.prefs', JSON.stringify(prefs))
    },
    { token: session.access_token, refresh: session.refresh_token, prefs: uiPrefs },
  )
  await page.goto(path)
  await expect(page.locator('form.gate-sheet')).toHaveCount(0)
}

/** Catalog ingredient ids used by the scenarios (shared seed catalog). */
export const ING = {
  egg: 1,
  milk: 2,
  rice: 12,
  lentil: 17,
  onion: 22,
  tomato: 24,
} as const

export type Stock = { ingredient_id: number; name_fa: string; quantity: string; min_threshold: string; status: string }

export async function stockOf(request: APIRequestContext, session: Session, ingredientId: number): Promise<number> {
  const stocks = await call<Stock[]>(request, session, 'GET', '/api/pantry/stocks?limit=200')
  const row = stocks.find((stock) => stock.ingredient_id === ingredientId)
  return row ? Number(row.quantity) : 0
}

export async function restock(
  request: APIRequestContext,
  session: Session,
  items: { ingredient_id: number; qty: string; expires_on?: string }[],
): Promise<void> {
  await call(request, session, 'POST', '/api/pantry/restocks', { reason: 'MANUAL', items })
}

/** yyyy-mm-dd, `days` from today. */
export function isoDay(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}
