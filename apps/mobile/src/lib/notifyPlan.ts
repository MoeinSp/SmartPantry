/*
 * What the device should notify, and when. Pure planning only: the native
 * scheduler (local notifications) takes this list and hands it to the OS.
 */
import type { Prefs } from '../prefs'
import { daysUntil } from './dates'
import { tr } from './i18n'

export type PlannedNotice = {
  id: number
  kind: 'expiry' | 'shopping' | 'weekly'
  title: string
  body: string
  at: Date
}

type Expiring = { name: string; expires_on?: string | null }

const NOTIFY_HOUR = 9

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

/** A stable id per item and day, so rescheduling replaces rather than duplicates. */
function noticeId(kind: PlannedNotice['kind'], key: string): number {
  let hash = kind === 'expiry' ? 1 : kind === 'shopping' ? 2 : 3
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return Math.abs(hash) % 2_000_000_000
}

export function planNotices(
  prefs: Prefs,
  input: { expiring: Expiring[]; lowCount: number },
  now: Date = new Date(),
): PlannedNotice[] {
  const out: PlannedNotice[] = []
  const place = (at: Date) => afterQuiet(at, prefs.quietFrom, prefs.quietTo)

  if (prefs.notifyExpiry) {
    for (const item of input.expiring) {
      if (!item.expires_on) continue
      const days = daysUntil(item.expires_on, now)
      if (days < 0) continue
      // Warn the configured number of days ahead, or today if that day has passed.
      const warnIn = Math.max(0, days - prefs.expiryWarnDays)
      const at = new Date(now)
      at.setDate(at.getDate() + warnIn)
      at.setHours(NOTIFY_HOUR, 0, 0, 0)
      if (at <= now) at.setTime(now.getTime() + 60_000)
      out.push({
        id: noticeId('expiry', `${item.name}|${item.expires_on}`),
        kind: 'expiry',
        title: tr('نزدیک انقضا', 'Expiring soon'),
        body:
          days === 0
            ? tr(`${item.name} امروز منقضی می‌شود.`, `${item.name} expires today.`)
            : tr(
                `${item.name} تا ${days} روز دیگر منقضی می‌شود.`,
                `${item.name} expires in ${days} ${days === 1 ? 'day' : 'days'}.`,
              ),
        at: place(at),
      })
    }
  }

  if (prefs.notifyShopping && input.lowCount > 0) {
    const at = new Date(now)
    at.setHours(18, 0, 0, 0)
    if (at <= now) at.setDate(at.getDate() + 1)
    out.push({
      id: noticeId('shopping', at.toDateString()),
      kind: 'shopping',
      title: tr('یادآور خرید', 'Shopping reminder'),
      body: tr(
        `${input.lowCount} قلم زیر آستانه است.`,
        `${input.lowCount} ${input.lowCount === 1 ? 'item is' : 'items are'} below the threshold.`,
      ),
      at: place(at),
    })
  }

  if (prefs.notifyWeekly) {
    // Friday morning, the start of the Iranian weekend.
    const at = new Date(now)
    at.setDate(at.getDate() + ((5 - at.getDay() + 7) % 7))
    at.setHours(10, 0, 0, 0)
    if (at <= now) at.setDate(at.getDate() + 7)
    out.push({
      id: noticeId('weekly', at.toDateString()),
      kind: 'weekly',
      title: tr('خلاصهٔ هفتگی', 'Weekly summary'),
      body: tr(
        'مصرف و دورریز این هفته و برنامهٔ هفتهٔ بعد آماده است.',
        "This week's usage and waste, and next week's plan, are ready.",
      ),
      at: place(at),
    })
  }

  return out.sort((a, b) => a.at.getTime() - b.at.getTime())
}
