import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'

import { purposeCopy, type Draft, type Inspection, type Purpose } from './types'
import { tr } from './i18n'
import { compressImage } from './compressImage'

const apiBase = String(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')

export function api(path: string): string {
  return `${apiBase}${path}`
}

export const TOKEN_KEY = 'smartpantry.token'
export const REFRESH_KEY = 'smartpantry.refresh'

/** The message every request throws when the session has expired. */
export const SESSION_ERROR = 'وارد حساب شو'

export function authHeader(): Record<string, string> {
  const token = localStorage.getItem(TOKEN_KEY)
  return token ? { Authorization: `Bearer ${token}` } : {}
}

// The long-lived refresh token lives in Capacitor Preferences (app-private native
// storage) on the phone, not in the WebView's localStorage. On the web it stays in
// localStorage. Writes are chained so a read never overtakes a pending write.
let refreshWrite: Promise<unknown> = Promise.resolve()

function onDevice(): boolean {
  return Capacitor.isNativePlatform()
}

function writeRefresh(value: string | null) {
  if (!onDevice()) {
    if (value) localStorage.setItem(REFRESH_KEY, value)
    else localStorage.removeItem(REFRESH_KEY)
    return
  }
  localStorage.removeItem(REFRESH_KEY)
  refreshWrite = refreshWrite
    .then(() => (value ? Preferences.set({ key: REFRESH_KEY, value }) : Preferences.remove({ key: REFRESH_KEY })))
    .catch(() => {})
}

export async function readRefresh(): Promise<string | null> {
  if (!onDevice()) return localStorage.getItem(REFRESH_KEY)
  await refreshWrite
  // Builds before 1.3 kept it in localStorage: move it over once.
  const legacy = localStorage.getItem(REFRESH_KEY)
  if (legacy) {
    writeRefresh(legacy)
    await refreshWrite
    return legacy
  }
  try {
    return (await Preferences.get({ key: REFRESH_KEY })).value
  } catch {
    return null
  }
}

/** Keep the pair the server just handed out. */
export function saveSession(access: string, refresh?: string | null) {
  localStorage.setItem(TOKEN_KEY, access)
  writeRefresh(refresh ?? null)
}

export function dropSession() {
  localStorage.removeItem(TOKEN_KEY)
  writeRefresh(null)
  window.dispatchEvent(new Event('smartpantry-session'))
}

/** Sign out on the server too, so the refresh token can't be used again. */
export async function endSession(): Promise<void> {
  const refresh = await readRefresh()
  dropSession()
  if (!refresh) return
  await fetch(api('/api/identity/logout'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refresh }),
  }).catch(() => {})
}

let refreshing: Promise<boolean> | null = null

/**
 * Trade the refresh token for a new pair. Concurrent callers share one request:
 * the server rotates tokens, so a second refresh with the same token would look
 * like theft and end the session.
 */
export function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing
  refreshing = (async () => {
    try {
      const refresh = await readRefresh()
      if (!refresh) return false
      const response = await fetch(api('/api/identity/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      })
      if (!response.ok) return false
      const body = (await response.json()) as { access_token?: string; refresh_token?: string }
      if (!body.access_token) return false
      saveSession(body.access_token, body.refresh_token ?? null)
      return true
    } catch {
      return false
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/** fetch with the bearer token; an expired access token is refreshed once and the call retried. */
export async function authedFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const send = () =>
    fetch(api(path), { ...init, headers: { ...(init.headers as Record<string, string>), ...authHeader() } })
  const response = await send()
  if (response.status !== 401 || !retry) return response
  if (!(await refreshSession())) return response
  return send()
}

export function errorText(payload: { detail?: unknown }, fallback: string): string {
  return typeof payload.detail === 'string' ? payload.detail : fallback
}

export async function readJson<T>(path: string): Promise<T> {
  const response = await authedFetch(path)
  if (response.status === 401) {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!response.ok) throw new Error('request failed')
  return response.json() as Promise<T>
}

export type Page<T> = { rows: T[]; total: number }

/** A list endpoint read a page at a time; the total comes from X-Total-Count. */
export async function readPage<T>(path: string): Promise<Page<T>> {
  const response = await authedFetch(path)
  if (response.status === 401) {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!response.ok) throw new Error('request failed')
  const rows = (await response.json()) as T[]
  const header = Number(response.headers.get('X-Total-Count'))
  return { rows, total: Number.isFinite(header) && header > 0 ? header : rows.length }
}

export async function sendJson(path: string, body: unknown): Promise<void> {
  const response = await authedFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { detail?: unknown }
    if (response.status === 401) {
      dropSession()
      throw new Error(SESSION_ERROR)
    }
    if (response.status === 409) throw new Error(tr('موجودی برای این کسر کافی نیست', 'Not enough in stock for this'))
    throw new Error(errorText(payload, tr('ثبت انجام نشد', 'Could not save')))
  }
}

export async function writeJson<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const response = await authedFetch(
    path,
    { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    // A 401 here means the current password was wrong, not that the session expired.
    path !== '/api/identity/password',
  )
  const payload = (await response.json().catch(() => ({}))) as { detail?: unknown }
  if (response.status === 401 && path !== '/api/identity/password') {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!response.ok) throw new Error(errorText(payload, tr('ثبت انجام نشد', 'Could not save')))
  return payload as T
}

export type Captured = {
  photoId: number
  drafts: Draft[]
  note: string
}

/** عکس را می‌فرستد، از سرویس بینایی می‌پرسد چه می‌بیند و سطرها را یکدست می‌کند. */
export async function inspectPhoto(file: File, purpose: Purpose): Promise<Captured> {
  const body = new FormData()
  const upload = await compressImage(file)
  body.append('file', upload, upload.name)
  const uploaded = await authedFetch('/api/media/photos', { method: 'POST', body })
  if (uploaded.status === 401) {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!uploaded.ok) throw new Error(tr('عکس فرستاده نشد', 'Photo upload failed'))
  const photo = (await uploaded.json()) as { photo_id: number }

  const inspected = await authedFetch('/api/vision/inspections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ photo_id: photo.photo_id, kind: purposeCopy[purpose].kind }),
  })
  if (inspected.status === 401) {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!inspected.ok) throw new Error(tr('عکس خوانده نشد', 'Could not read the photo'))
  const inspection = (await inspected.json()) as Inspection

  return {
    photoId: photo.photo_id,
    note: inspection.note,
    drafts: inspection.items.map((item, index) => ({
      key: `${photo.photo_id}-${index}`,
      ingredient_id: item.ingredient_id,
      name_fa: item.name_fa ?? item.raw_label,
      unit: item.unit ?? 'pcs',
      qty: item.quantity ?? '',
      raw_label: item.raw_label,
      confidence: Number(item.confidence),
      price: item.price ?? null,
    })),
  }
}