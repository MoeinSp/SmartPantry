import { describe, expect, it } from 'vitest'
import { finish, leftOf, pauseTimer, resetTimer, startTimer, type Timers } from './timers'

describe('kitchen timers', () => {
  it('runs several timers at once from the wall clock', () => {
    let timers: Timers = {}
    timers = startTimer(timers, 0, 60, 0)
    timers = startTimer(timers, 2, 300, 10_000)
    expect(leftOf(timers[0], 30_000)).toBe(30)
    expect(leftOf(timers[2], 30_000)).toBe(280)
  })

  it('pauses and resumes where it stopped', () => {
    let timers = startTimer({}, 1, 120, 0)
    timers = pauseTimer(timers, 1, 20_000)
    expect(timers[1]).toEqual({ total: 120, left: 100, endsAt: null })
    expect(leftOf(timers[1], 999_000)).toBe(100)
    timers = startTimer(timers, 1, 120, 50_000)
    expect(leftOf(timers[1], 60_000)).toBe(90)
  })

  it('rings each timer once when it reaches zero', () => {
    let timers = startTimer(startTimer({}, 0, 10, 0), 1, 100, 0)
    const first = finish(timers, 10_000)
    expect(first.rang).toEqual([0])
    timers = first.timers
    expect(timers[0]).toEqual({ total: 10, left: 0, endsAt: null })
    expect(finish(timers, 11_000).rang).toEqual([])
    expect(leftOf(timers[1], 11_000)).toBe(89)
  })

  it('starts a finished timer over and forgets a reset one', () => {
    let timers = finish(startTimer({}, 0, 10, 0), 10_000).timers
    timers = startTimer(timers, 0, 10, 20_000)
    expect(leftOf(timers[0], 20_000)).toBe(10)
    expect(resetTimer(timers, 0)).toEqual({})
  })
})
