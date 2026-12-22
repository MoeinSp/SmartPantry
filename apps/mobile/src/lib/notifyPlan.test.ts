import { describe, expect, it } from 'vitest'
import { defaultPrefs } from '../prefs'
import { afterQuiet, inQuietHours, planNotices, shoppingMemory } from './notifyPlan'

const thursdayNoon = new Date(2026, 10, 26, 12, 0)
const only = (kind: 'expiry' | 'shopping' | 'weekly') => ({
  ...defaultPrefs,
  notifyExpiry: kind === 'expiry',
  notifyShopping: kind === 'shopping',
  notifyWeekly: kind === 'weekly',
})
const when = (at: Date) => [at.getMonth() + 1, at.getDate(), at.getHours()]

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

describe('expiry notices', () => {
  const plan = (expiring: { name: string; expires_on: string | null }[], prefs = only('expiry')) =>
    planNotices(prefs, { expiring, shopping: null }, thursdayNoon)

  it('warns ahead, the day before and on the day, worded for the day it arrives', () => {
    const notices = plan([{ name: 'شیر', expires_on: '2026-12-01' }])
    expect(notices.map((n) => when(n.at))).toEqual([[11, 28, 9], [11, 30, 9], [12, 1, 9]])
    expect(notices.map((n) => n.body)).toEqual(['تا ۳ روز دیگر: شیر', 'فردا: شیر', 'امروز: شیر'])
  })

  it('puts everything for one morning in one message', () => {
    const names = ['شیر', 'ماست', 'پنیر', 'خامه', 'کره']
    const notices = plan([...names.map((name) => ({ name, expires_on: '2026-11-27' })), { name: 'نان', expires_on: '2026-11-28' }])
    expect(notices[0].body).toBe('امروز: شیر، ماست، پنیر و ۲ قلم دیگر\nفردا: نان')
    expect(new Set(notices.map((n) => n.id)).size).toBe(notices.length)
  })

  it('says nothing about past dates, no date, or a moment already gone', () => {
    expect(plan([{ name: 'الف', expires_on: '2026-11-20' }, { name: 'ب', expires_on: null }, { name: 'پ', expires_on: '2026-11-26' }])).toEqual([])
  })

  it('warns only on the day when the warning is set to zero days', () => {
    expect(plan([{ name: 'شیر', expires_on: '2026-12-01' }], { ...only('expiry'), expiryWarnDays: 0 }).map((n) => when(n.at))).toEqual([[12, 1, 9]])
  })

  it('counts days from the delivery day when quiet hours push it to the next morning', () => {
    const prefs = { ...only('expiry'), quietFrom: '08:30', quietTo: '07:00' }
    for (const notice of plan([{ name: 'شیر', expires_on: '2026-12-01' }], prefs)) {
      expect(inQuietHours(notice.at, prefs.quietFrom, prefs.quietTo)).toBe(false)
      if (notice.body.startsWith('امروز')) expect(when(notice.at)).toEqual([12, 1, 7])
    }
  })
})

describe('shopping reminder', () => {
  const prefs = only('shopping')

  it('rings once in the evening and stays put when the app opens again', () => {
    const first = shoppingMemory(['شیر'], null, prefs, thursdayNoon)
    expect(when(new Date(first.at))).toEqual([11, 26, 18])
    const again = shoppingMemory(['شیر', 'نان'], first, prefs, new Date(2026, 10, 26, 15, 0))
    expect(again).toEqual({ names: ['شیر', 'نان'], at: first.at })
    expect(planNotices(prefs, { expiring: [], shopping: again }, thursdayNoon)[0].body).toBe('رو به تمام شدن: شیر، نان')
  })

  it('does not repeat for the same items, but does for a new one', () => {
    const first = shoppingMemory(['شیر'], null, prefs, thursdayNoon)
    const friday = new Date(2026, 10, 27, 12, 0)
    const same = shoppingMemory(['شیر'], first, prefs, friday)
    expect(planNotices(prefs, { expiring: [], shopping: same }, friday)).toEqual([])
    const more = shoppingMemory(['شیر', 'نان'], same, prefs, friday)
    expect(when(new Date(more.at))).toEqual([11, 27, 18])
  })

  it('goes away when nothing is low', () => {
    const shopping = shoppingMemory([], { names: ['شیر'], at: thursdayNoon.getTime() + 1000 }, prefs, thursdayNoon)
    expect(planNotices(prefs, { expiring: [], shopping }, thursdayNoon)).toEqual([])
  })
})

describe('planNotices', () => {
  it('plans several Fridays, so it keeps coming with the app closed', () => {
    const weekly = planNotices(only('weekly'), { expiring: [], shopping: null }, thursdayNoon)
    expect(weekly.length).toBeGreaterThanOrEqual(4)
    for (const notice of weekly) expect(notice.at.getDay()).toBe(5)
  })

  it('respects the toggles and never lands inside quiet hours', () => {
    const input = { expiring: [{ name: 'شیر', expires_on: '2026-12-01' }], shopping: { names: ['نان'], at: new Date(2026, 10, 26, 18).getTime() } }
    const off = { ...defaultPrefs, notifyExpiry: false, notifyShopping: false, notifyWeekly: false }
    expect(planNotices(off, input, thursdayNoon)).toEqual([])
    const plan = planNotices({ ...defaultPrefs, notifyWeekly: true, quietFrom: '08:00', quietTo: '20:00' }, input, thursdayNoon)
    expect(new Set(plan.map((n) => n.kind))).toEqual(new Set(['expiry', 'shopping', 'weekly']))
    for (const notice of plan) expect(inQuietHours(notice.at, '08:00', '20:00')).toBe(false)
  })
})
