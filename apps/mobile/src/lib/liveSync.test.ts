import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { refreshFor, startLiveSync } from './liveSync'
import { pathOf, viewOf, pathFromUrl } from './routes'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('live sync', () => {
  it('a pantry change marks kitchen and household data stale', async () => {
    const client = new QueryClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await refreshFor(client, 'pantry')
    const keys = spy.mock.calls.map((call) => call[0]?.queryKey?.[0])
    expect(keys).toEqual(expect.arrayContaining(['household', 'pantry', 'recipes', 'shopping']))
  })

  it('a planner change refreshes the planner only, plus the feed', async () => {
    const client = new QueryClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await refreshFor(client, 'planner')
    expect(spy.mock.calls.map((call) => call[0]?.queryKey?.[0]).sort()).toEqual(['household', 'planner'])
  })

  it('does not open a stream when signed out', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const stop = startLiveSync(new QueryClient())
    stop()
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('invite links', () => {
  it('open the household screen with the code', () => {
    expect(viewOf(pathFromUrl('smartpantry://join/AB12CD') ?? '')).toEqual({ name: 'household', code: 'AB12CD' })
    expect(viewOf('/join/AB12CD')).toEqual({ name: 'household', code: 'AB12CD' })
    expect(viewOf('/settings/household')).toEqual({ name: 'household' })
    expect(pathOf({ name: 'household' })).toBe('/settings/household')
    expect(pathOf({ name: 'household', code: 'AB12CD' })).toBe('/join/AB12CD')
  })
})
