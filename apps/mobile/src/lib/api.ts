import { purposeCopy, type Draft, type Inspection, type Purpose } from './types'

const apiBase = String(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')

export function api(path: string): string {
  return `${apiBase}${path}`
}

export const TOKEN_KEY = 'smartpantry.token'

/** The message every request throws when the session has expired. */
export const SESSION_ERROR = 'وارد حساب شو'

export function authHeader(): Record<string, string> {
  const token = localStorage.getItem(TOKEN_KEY)
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export function dropSession() {
  localStorage.removeItem(TOKEN_KEY)
  window.dispatchEvent(new Event('smartpantry-session'))
}

export function errorText(payload: { detail?: unknown }, fallback: string): string {
  return typeof payload.detail === 'string' ? payload.detail : fallback
}

export async function readJson<T>(path: string): Promise<T> {
  const response = await fetch(api(path), { headers: authHeader() })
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
  const response = await fetch(api(path), { headers: authHeader() })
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
  const response = await fetch(api(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { detail?: unknown }
    if (response.status === 401) {
      dropSession()
      throw new Error(SESSION_ERROR)
    }
    if (response.status === 409) throw new Error('موجودی برای این کسر کافی نیست')
    throw new Error(errorText(payload, 'ثبت انجام نشد'))
  }
}

export async function writeJson<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(api(path), {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify(body),
  })
  const payload = (await response.json().catch(() => ({}))) as { detail?: unknown }
  if (response.status === 401 && path !== '/api/identity/password') {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!response.ok) throw new Error(errorText(payload, 'ثبت انجام نشد'))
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
  body.append('file', file)
  const uploaded = await fetch(api('/api/media/photos'), { method: 'POST', body, headers: authHeader() })
  if (uploaded.status === 401) {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!uploaded.ok) throw new Error('عکس فرستاده نشد')
  const photo = (await uploaded.json()) as { photo_id: number }

  const inspected = await fetch(api('/api/vision/inspections'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify({ photo_id: photo.photo_id, kind: purposeCopy[purpose].kind }),
  })
  if (inspected.status === 401) {
    dropSession()
    throw new Error(SESSION_ERROR)
  }
  if (!inspected.ok) throw new Error('عکس خوانده نشد')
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