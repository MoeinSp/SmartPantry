import { describe, expect, it } from 'vitest'
import { defaultPrefs } from '../prefs'
import { afterQuiet, inQuietHours, planNotices } from './notifyPlan'

const thursdayNoon = new Date(2026, 10, 26, 12, 0)

describe('quiet hours', () => {
  it('handles a window across midnight', () => {
    expect(inQuietHours(new Date(2026, 10, 26, 23, 0), '22:00', '08:00')).toBe(true)
    expect(inQuietHours(new Date(2026, 10, 26, 7, 59), '22:00', '08:00')).toBe(true)
    expect(inQuietHours(new Date(2026, 10, 26, 8, 0), '22:00', '08:00')).toBe(false)
  })

  it('moves a quiet-time notice to the end of the window', () => {
    const moved = afterQuiet(new Date(2026, 10, 26, 23, 30), '22:00', '08:00')
    expect([moved.getDate(), moved.getHours()]).toEqual([27, 8])
  })
})

describe('planNotices', () => {
  const input = { expiring: [{ name: 'شیر', expires_on: '2026-12-01' }], lowCount: 2 }

  it('warns the configured days ahead of expiry', () => {
    const [expiry] = planNotices({ ...defaultPrefs, expiryWarnDays: 3 }, input, thursdayNoon).filter(
      (n) => n.kind === 'expiry',
    )
    expect([expiry.at.getDate(), expiry.at.getHours()]).toEqual([28, 9])
  })

  it('respects each toggle', () => {
    const none = planNotices(
      { ...defaultPrefs, notifyExpiry: false, notifyShopping: false, notifyWeekly: false },
      input,
      thursdayNoon,
    )
    expect(none).toEqual([])
    const weekly = planNotices({ ...defaultPrefs, notifyWeekly: true }, input, thursdayNoon)
    expect(weekly.find((n) => n.kind === 'weekly')?.at.getDay()).toBe(5)
  })

  it('never lands inside quiet hours', () => {
    const plan = planNotices({ ...defaultPrefs, notifyWeekly: true, quietFrom: '08:00', quietTo: '20:00' }, input, thursdayNoon)
    for (const notice of plan) expect(inQuietHours(notice.at, '08:00', '20:00')).toBe(false)
  })
})
