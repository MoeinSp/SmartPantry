import { describe, expect, it } from 'vitest'
import { isValidCode, normalizeCode, scanBarcode } from './barcode'
import { pathOf, viewOf } from './routes'

describe('barcode codes', () => {
  it('turns Persian and Arabic digits into ASCII and drops spaces and dashes', () => {
    expect(normalizeCode(' ۶۲۶۰-۰۰۰ ٠٠١ ')).toBe('6260000001')
  })

  it('accepts only 4–64 letters or digits', () => {
    expect(isValidCode('6260000000001')).toBe(true)
    expect(isValidCode('abc')).toBe(false)
    expect(isValidCode('x'.repeat(65))).toBe(false)
    expect(isValidCode('12 34')).toBe(false)
  })

  it('falls back to typing on the web', async () => {
    expect(await scanBarcode()).toEqual({ kind: 'unavailable', reason: 'web' })
  })
})

describe('pantry routes', () => {
  it('round-trips the Pantry Pro screens', () => {
    for (const view of [{ name: 'stock', id: 12 }, { name: 'history' }, { name: 'locations' }] as const) {
      expect(viewOf(pathOf(view))).toEqual(view)
    }
    expect(pathOf({ name: 'stock', id: 12 })).toBe('/pantry/items/12')
    expect(viewOf('/pantry/items/abc')).toBeNull()
  })
})
