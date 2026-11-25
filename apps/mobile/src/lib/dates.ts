/* Expiry dates: days left, a short Persian label and a Shamsi date. */
import { toman } from './format'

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

/** «۵ آذر» in the Shamsi calendar. */
export function shamsi(iso: string): string {
  const [y, m, d] = parts(iso)
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}

/** Rows with an expiry date inside the window, soonest first. */
export function expiringSoon<T extends { expires_on?: string | null }>(
  rows: T[],
  today: Date = new Date(),
): { row: T; days: number }[] {
  return rows
    .flatMap((row) => (row.expires_on ? [{ row, days: daysUntil(row.expires_on, today) }] : []))
    .filter((entry) => entry.days <= EXPIRY_SOON_DAYS)
    .sort((a, b) => a.days - b.days)
}
