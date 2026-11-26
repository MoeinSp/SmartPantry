/* Expiry dates: days left, a short Persian label and a Shamsi date. */
import { toman } from './format'
import { loadPrefs } from '../prefs'

const DAY = 86_400_000

/** Items expiring within this many days count as "close to expiry". */
export const EXPIRY_SOON_DAYS = 3

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return [y, m, d]
}

/** Whole days from today to the date (negative once it has passed). */
export function daysUntil(iso: string, today: Date = new Date()): number {
  const [y, m, d] = parts(iso)
  const target = Date.UTC(y, m - 1, d)
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((target - now) / DAY)
}

export function expiryLabel(days: number): string {
  if (days < 0) return 'گذشته'
  if (days === 0) return 'امروز'
  if (days === 1) return 'فردا'
  return `${toman(String(days))} روز دیگر`
}

/** «۵ آذر»: Shamsi by default, Gregorian when the user picks it; digits follow the digits setting. */
export function shamsi(iso: string): string {
  const [y, m, d] = parts(iso)
  const prefs = loadPrefs()
  const calendar = prefs.calendar === 'gregorian' ? 'gregory' : 'persian'
  const numbering = prefs.digits === 'latn' ? 'latn' : 'arabext'
  return new Intl.DateTimeFormat(`fa-IR-u-ca-${calendar}-nu-${numbering}`, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)))
}

/** How many days ahead counts as "close to expiry" (the pantry setting). */
export function expiryWindow(): number {
  const days = Number(loadPrefs().expiryWarnDays)
  return Number.isFinite(days) && days >= 0 ? days : EXPIRY_SOON_DAYS
}

/** Rows with an expiry date inside the window, soonest first. */
export function expiringSoon<T extends { expires_on?: string | null }>(
  rows: T[],
  today: Date = new Date(),
  window: number = expiryWindow(),
): { row: T; days: number }[] {
  return rows
    .flatMap((row) => (row.expires_on ? [{ row, days: daysUntil(row.expires_on, today) }] : []))
    .filter((entry) => entry.days <= window)
    .sort((a, b) => a.days - b.days)
}
