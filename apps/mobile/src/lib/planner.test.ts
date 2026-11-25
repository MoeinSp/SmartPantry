import { describe, expect, it } from 'vitest'
import { addDays, bySlot, isoDay, saturdayOf } from './planner'
import { pathOf, viewOf } from './routes'
import type { MealEntry } from './types'

function entry(entry_id: number, slot: string): MealEntry {
  return { entry_id, slot, day: '2026-11-25', recipe_id: 1, title: 't', servings: 2, minutes: 0 }
}

describe('planner dates', () => {
  it('weeks start on Saturday, like the API', () => {
    expect(saturdayOf('2026-11-25')).toBe('2026-11-21') // Wednesday
    expect(saturdayOf('2026-11-21')).toBe('2026-11-21') // Saturday itself
    expect(saturdayOf('2026-11-27')).toBe('2026-11-21') // Friday ends the week
    expect(saturdayOf('2026-11-28')).toBe('2026-11-28')
  })

  it('adds days across month ends', () => {
    expect(addDays('2026-11-28', 7)).toBe('2026-12-05')
    expect(addDays('2026-12-05', -7)).toBe('2026-11-28')
  })

  it('formats the local calendar day, not UTC', () => {
    expect(isoDay(new Date(2026, 10, 25, 23, 50))).toBe('2026-11-25')
  })

  it('orders a day by slot', () => {
    const sorted = bySlot([entry(1, 'dinner'), entry(2, 'breakfast'), entry(3, 'lunch'), entry(4, 'snack')])
    expect(sorted.map((row) => row.slot)).toEqual(['breakfast', 'lunch', 'dinner', 'snack'])
  })
})

describe('planner routes', () => {
  it.each(['/planner', '/assistant'])('%s round-trips', (path) => {
    const view = viewOf(path)
    expect(view).not.toBeNull()
    expect(pathOf(view!)).toBe(path)
  })
})
