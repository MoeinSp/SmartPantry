/*
 * What the device should notify, and when. Pure planning only: lib/notifications
 * takes this list and hands it to the OS. The phone delivers it later without the
 * app running, so every text is written for the day it arrives, not for today.
 */
import type { Prefs } from '../prefs'
import { daysUntil } from './dates'
import { localDigits } from './format'
import { tr } from './i18n'

export type PlannedNotice = {
  id: number
  kind: 'expiry' | 'shopping' | 'weekly'
  title: string
  body: string
  at: Date
  /** The screen a tap opens. */
  path: string
}

type Expiring = { name: string; expires_on?: string | null }

/** The low items the last shopping reminder covered, and when it rings. */
export type ShoppingMemory = { names: string[]; at: number }

const EXPIRY_HOUR = 9
const SHOPPING_HOUR = 18
const WEEKLY_HOUR = 10
/** How far ahead to plan; opening the app plans again from that day. */
const HORIZON_DAYS = 60
const WEEKS = 4

function minutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number)
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
}

/** Inside the quiet window? Handles windows that cross midnight (22:00 → 08:00). */
export function inQuietHours(at: Date, from: string, to: string): boolean {
  const now = at.getHours() * 60 + at.getMinutes()
  const start = minutes(from)
  const end = minutes(to)
  if (start === end) return false
  return start < end ? now >= start && now < end : now >= start || now < end
}

/** Push a time out of the quiet window to the moment it ends. */
export function afterQuiet(at: Date, from: string, to: string): Date {
  if (!inQuietHours(at, from, to)) return at
  const end = minutes(to)
  const next = new Date(at)
  next.setHours(Math.floor(end / 60), end % 60, 0, 0)
  if (next <= at) next.setDate(next.getDate() + 1)
  return next
}

/** A stable id per kind and day, so planning again replaces rather than duplicates. */
function noticeId(kind: PlannedNotice['kind'], at: Date): number {
  const day = Math.round(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000)
  return day * 10 + (kind === 'expiry' ? 1 : kind === 'shopping' ? 2 : 3)
}

function onDay(now: Date, days: number, hour: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, 0, 0, 0)
}

/** «شیر، ماست، پنیر و ۲ قلم دیگر» */
function nameList(names: string[]): string {
  const shown = names.slice(0, 3).join(tr('، ', ', '))
  const rest = names.length - 3
  return rest > 0 ? shown + localDigits(tr(` و ${rest} قلم دیگر`, ` and ${rest} more`)) : shown
}

function dayLabel(days: number): string {
  if (days === 0) return tr('امروز', 'Today')
  if (days === 1) return tr('فردا', 'Tomorrow')
  return localDigits(tr(`تا ${days} روز دیگر`, `In ${days} days`))
}

/** One message a morning: what reaches its date that day, the next, or in the warning days. */
function expiryNotices(prefs: Prefs, items: Expiring[], now: Date, place: (at: Date) => Date): PlannedNotice[] {
  const warn = Math.max(0, Number(prefs.expiryWarnDays) || 0)
  const steps = [...new Set([0, 1, warn])].filter((days) => days <= warn).sort((a, b) => a - b)
  const out: PlannedNotice[] = []
  for (let day = 0; day <= HORIZON_DAYS; day += 1) {
    const at = place(onDay(now, day, EXPIRY_HOUR))
    if (at <= now) continue
    const lines = steps.flatMap((days) => {
      const names = items.filter((item) => item.expires_on && daysUntil(item.expires_on, at) === days).map((item) => item.name)
      return names.length ? [`${dayLabel(days)}: ${nameList(names)}`] : []
    })
    if (!lines.length) continue
    out.push({
      id: noticeId('expiry', at),
      kind: 'expiry',
      title: tr('نزدیک انقضا', 'Expiring soon'),
      body: lines.join('\n'),
      at,
      path: '/pantry',
    })
  }
  return out
}

/**
 * One evening reminder when something new runs low. The memory keeps a reminder that
 * is already waiting where it is, and stops the same items from ringing every day.
 */
export function shoppingMemory(low: string[], last: ShoppingMemory | null, prefs: Prefs, now: Date = new Date()): ShoppingMemory {
  if (!low.length) return { names: [], at: 0 }
  if (last && last.at > now.getTime()) return { names: low, at: last.at }
  if (last && low.every((name) => last.names.includes(name))) return { names: low, at: last.at }
  const today = afterQuiet(onDay(now, 0, SHOPPING_HOUR), prefs.quietFrom, prefs.quietTo)
  const at = today > now ? today : afterQuiet(onDay(now, 1, SHOPPING_HOUR), prefs.quietFrom, prefs.quietTo)
  return { names: low, at: at.getTime() }
}

export function planNotices(
  prefs: Prefs,
  input: { expiring: Expiring[]; shopping: ShoppingMemory | null },
  now: Date = new Date(),
): PlannedNotice[] {
  const out: PlannedNotice[] = []
  const place = (at: Date) => afterQuiet(at, prefs.quietFrom, prefs.quietTo)

  if (prefs.notifyExpiry) out.push(...expiryNotices(prefs, input.expiring, now, place))

  if (prefs.notifyShopping && input.shopping && input.shopping.names.length > 0) {
    // Quiet hours may have changed since the reminder was set.
    const at = place(new Date(input.shopping.at))
    if (at > now) {
      out.push({
        id: noticeId('shopping', at),
        kind: 'shopping',
        title: tr('یادآور خرید', 'Shopping reminder'),
        body: tr(`رو به تمام شدن: ${nameList(input.shopping.names)}`, `Running low: ${nameList(input.shopping.names)}`),
        at,
        path: '/shopping',
      })
    }
  }

  if (prefs.notifyWeekly) {
    // Friday morning, the Iranian weekend; a few weeks ahead in case the app stays closed.
    const friday = (5 - now.getDay() + 7) % 7
    for (let week = 0; week <= WEEKS; week += 1) {
      const at = place(onDay(now, friday + week * 7, WEEKLY_HOUR))
      if (at <= now) continue
      out.push({
        id: noticeId('weekly', at),
        kind: 'weekly',
        title: tr('خلاصهٔ هفتگی', 'Weekly summary'),
        body: tr('ببین این هفته چه مصرف شد و چه دور ریخته شد.', 'See what was used and what was thrown away this week.'),
        at,
        path: '/pantry/history',
      })
    }
  }

  return out.sort((a, b) => a.at.getTime() - b.at.getTime())
}
