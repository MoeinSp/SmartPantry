import { describe, expect, it } from 'vitest'
import { defaultPrefs, knownPrefs, loadPrefs, savePrefs } from '../prefs'
import { expiringSoon, shamsi } from './dates'
import { money } from './format'

const today = new Date(2026, 10, 26)
const rows = [{ expires_on: '2026-11-28' }, { expires_on: '2026-12-03' }]

describe('settings change behaviour', () => {
  it('the expiry warning window follows the pantry setting', () => {
    expect(expiringSoon(rows, today)).toHaveLength(1)
    savePrefs({ ...loadPrefs(), expiryWarnDays: 7 })
    expect(expiringSoon(rows, today)).toHaveLength(2)
  })

  it('currency switches between toman and rial', () => {
    savePrefs({ ...loadPrefs(), digits: 'latn' })
    expect(money(1500)).toBe('1,500 تومان')
    savePrefs({ ...loadPrefs(), currency: 'rial' })
    expect(money(1500)).toBe('15,000 ریال')
  })

  it('calendar switches between Shamsi and Gregorian', () => {
    savePrefs({ ...loadPrefs(), digits: 'latn' })
    const persian = shamsi('2026-11-26')
    savePrefs({ ...loadPrefs(), calendar: 'gregorian' })
    expect(shamsi('2026-11-26')).not.toBe(persian)
    expect(shamsi('2026-11-26')).toContain('26')
  })

  it('language sets the document direction', () => {
    savePrefs({ ...loadPrefs(), language: 'en' })
    expect(document.documentElement.dir).toBe('ltr')
    savePrefs({ ...loadPrefs(), language: 'fa' })
    expect(document.documentElement.dir).toBe('rtl')
  })

  it('diets sync as a list and wrong types from the server are dropped', () => {
    expect(knownPrefs({ diets: ['vegan'], expiryWarnDays: '5', keepAwake: false })).toEqual({
      diets: ['vegan'],
      keepAwake: false,
    })
    expect(defaultPrefs.diets).toEqual([])
  })
})
