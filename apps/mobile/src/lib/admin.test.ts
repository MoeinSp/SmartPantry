import { describe, expect, it } from 'vitest'
import { priceUnit, pricesCsv, readPricesCsv, shownPrice, storedPrice, type PriceRow } from './admin'

const rows: PriceRow[] = [
  { ingredient_id: 7, name_fa: 'برنج', name_en: 'rice', category: 'grain', unit: 'g', unit_price: '210' },
  { ingredient_id: 2, name_fa: 'شیر', name_en: 'milk', category: 'dairy', unit: 'ml', unit_price: null },
  { ingredient_id: 1, name_fa: 'تخم‌مرغ', name_en: 'egg', category: 'dairy', unit: 'pcs', unit_price: '14000' },
]

describe('admin prices', () => {
  it('shows gram and millilitre prices per kilo and litre', () => {
    expect(priceUnit('g')).toBe('kg')
    expect(priceUnit('ml')).toBe('l')
    expect(priceUnit('pcs')).toBe('pcs')
    expect(shownPrice('210', 'g')).toBe('210000')
    expect(shownPrice('14000', 'pcs')).toBe('14000')
    expect(shownPrice(null, 'g')).toBe('')
  })

  it('stores what was typed per catalog unit, with Persian digits and separators', () => {
    expect(storedPrice('۲۷۵٬۵۰۰', 'g')).toBe('275.5')
    expect(storedPrice('275,500', 'g')).toBe('275.5')
    expect(storedPrice('15000', 'pcs')).toBe('15000')
    expect(storedPrice('', 'g')).toBeNull()
    expect(storedPrice('abc', 'g')).toBeUndefined()
    expect(storedPrice('-1', 'g')).toBeUndefined()
  })

  it('reads back its own CSV export, by id or by Persian name', () => {
    const csv = pricesCsv(rows)
    expect(csv.startsWith('﻿ingredient_id,name,per,price')).toBe(true)
    expect(readPricesCsv(csv, rows).prices).toEqual(
      new Map([
        [7, '210000'],
        [2, ''],
        [1, '14000'],
      ]),
    )

    const edited = 'ingredient_id,name,per,price\n,برنج,kg,250000\n999,ناشناخته,kg,1\n"1","تخم‌مرغ, درشت",pcs,15000\n'
    const read = readPricesCsv(edited, rows)
    expect(read.prices.get(7)).toBe('250000')
    expect(read.prices.get(1)).toBe('15000')
    expect(read.unknown).toEqual([3])
  })
})
