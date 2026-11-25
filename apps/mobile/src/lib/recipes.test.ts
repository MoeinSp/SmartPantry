import { describe, expect, it } from 'vitest'
import { activeFilters, clock, filterQuery, isRecipeQuery, latinDigits, recipeKeys } from './recipes'
import { bodyOf, empty, formOf, type Form } from './recipeForm'
import { pathOf, viewOf } from './routes'
import type { RecipeFull } from './recipes'

describe('recipe helpers', () => {
  it('builds a query string and leaves empty filters out', () => {
    expect(filterQuery({})).toBe('')
    expect(filterQuery({ q: '  کوکو ', tags: ['vegan', 'quick'], only_available: true, favorites: false })).toBe(
      `?q=${encodeURIComponent('کوکو')}&tags=vegan&tags=quick&only_available=true`,
    )
  })

  it('counts active filters without the search text', () => {
    expect(activeFilters({ q: 'x' })).toBe(0)
    expect(activeFilters({ max_total_time_min: 20, tags: ['dinner', 'quick'], mine: true })).toBe(4)
  })

  it('reads Persian and Arabic digits', () => {
    expect(latinDigits('۱٫۵')).toBe('1.5')
    expect(latinDigits(' ٢٥ ')).toBe('25')
  })

  it('picks out one recipe\'s own queries', () => {
    expect(isRecipeQuery(recipeKeys.detail(7), 7)).toBe(true)
    expect(isRecipeQuery(recipeKeys.detail(7, 4), 7)).toBe(true)
    expect(isRecipeQuery(recipeKeys.missing(7), 7)).toBe(true)
    expect(isRecipeQuery(recipeKeys.preview(7, 2), 7)).toBe(true)
    expect(isRecipeQuery(recipeKeys.detail(8), 7)).toBe(false)
    expect(isRecipeQuery(recipeKeys.filtered({}), 7)).toBe(false)
    expect(isRecipeQuery(recipeKeys.suggestions(5), 7)).toBe(false)
  })

  it('formats timers', () => {
    expect(clock(90)).toBe('1:30')
    expect(clock(3605)).toBe('1:00:05')
    expect(clock(-3)).toBe('0:00')
  })
})

describe('recipe form', () => {
  const filled = (): Form => ({
    ...empty(),
    title: 'املت',
    lines: [
      { key: 'a', ingredient_id: 3, qty: '۲', is_optional: false },
      { key: 'b', ingredient_id: null, qty: '', is_optional: false },
    ],
    steps: [
      { key: 's1', body: 'گوجه را تفت بده', minutes: '۵' },
      { key: 's2', body: '  ', minutes: '' },
      { key: 's3', body: 'تخممرغ بزن', minutes: '' },
    ],
  })

  it('turns a filled form into a request, skipping blank rows', () => {
    const result = bodyOf(filled())
    expect('body' in result).toBe(true)
    if (!('body' in result)) return
    expect(result.body.items).toEqual([{ ingredient_id: 3, qty: '2', is_optional: false }])
    expect(result.body.steps).toEqual([
      { body: 'گوجه را تفت بده', timer_sec: 300 },
      { body: 'تخممرغ بزن', timer_sec: null },
    ])
  })

  it('names the first problem', () => {
    expect(bodyOf({ ...filled(), title: ' ' })).toEqual({ problem: 'نام دستور را بنویس.' })
    expect(bodyOf({ ...filled(), lines: [{ key: 'a', ingredient_id: null, qty: '2', is_optional: false }] })).toEqual({
      problem: 'برای هر ردیف یک ماده انتخاب کن.',
    })
    expect(bodyOf({ ...filled(), lines: [{ key: 'a', ingredient_id: 3, qty: '0', is_optional: false }] })).toEqual({
      problem: 'مقدار هر ماده باید بیشتر از صفر باشد.',
    })
    const twice = filled()
    twice.lines = [twice.lines[0], { ...twice.lines[0], key: 'c' }]
    expect(bodyOf(twice)).toEqual({ problem: 'یک ماده دو بار آمده.' })
    expect(bodyOf({ ...filled(), steps: [] })).toEqual({ problem: 'دست کم یک گام بنویس.' })
  })

  it('loads a saved recipe back into the form', () => {
    const recipe = {
      title: 'املت',
      prep_time_min: 5,
      cook_time_min: 10,
      base_servings: 2,
      difficulty: 'easy',
      tags: ['breakfast', 'unknown'],
      items: [{ ingredient_id: 3, required_qty: '2', is_optional: true }],
      steps: [{ position: 1, body: 'بپز', timer_sec: 90 }],
    } as unknown as RecipeFull
    const form = formOf(recipe)
    expect(form.tags).toEqual(['breakfast'])
    expect(form.servings).toBe(2)
    expect(form.steps[0].minutes).toBe('1.5')
    const round = bodyOf(form)
    expect('body' in round && round.body.steps[0].timer_sec).toBe(90)
  })
})

describe('recipe routes', () => {
  it('round-trips the new screens', () => {
    for (const view of [
      { name: 'recipe-edit' as const },
      { name: 'recipe-edit' as const, id: 7 },
      { name: 'cook' as const, id: 7 },
      { name: 'cook' as const, id: 7, servings: 4 },
    ]) {
      expect(viewOf(pathOf(view), null)).toEqual(view)
    }
  })
})
