/*
 * Several kitchen timers at once, one per recipe step. Each keeps time from the
 * wall clock (an end time while running, the seconds left while paused), so
 * they survive moving between steps and the app sleeping in the background.
 */
import { useEffect, useState } from 'react'
import { tap } from './native'

export type Timer = { total: number; left: number; endsAt: number | null }
export type Timers = Record<number, Timer>

/** Seconds left on a timer at a moment. */
export function leftOf(timer: Timer, now: number): number {
  return timer.endsAt === null ? timer.left : Math.max(0, Math.round((timer.endsAt - now) / 1000))
}

export function startTimer(timers: Timers, key: number, total: number, now: number): Timers {
  const current = timers[key]
  const from = current && leftOf(current, now) > 0 ? leftOf(current, now) : total
  return { ...timers, [key]: { total, left: from, endsAt: now + from * 1000 } }
}

export function pauseTimer(timers: Timers, key: number, now: number): Timers {
  const current = timers[key]
  if (!current || current.endsAt === null) return timers
  return { ...timers, [key]: { ...current, left: leftOf(current, now), endsAt: null } }
}

export function resetTimer(timers: Timers, key: number): Timers {
  const rest = { ...timers }
  delete rest[key]
  return rest
}

/** Running timers that reached zero by now; they stop at zero and stay listed as done. */
export function finish(timers: Timers, now: number): { timers: Timers; rang: number[] } {
  const rang: number[] = []
  const next: Timers = { ...timers }
  for (const [key, timer] of Object.entries(timers)) {
    if (timer.endsAt !== null && leftOf(timer, now) === 0) {
      next[Number(key)] = { ...timer, left: 0, endsAt: null }
      rang.push(Number(key))
    }
  }
  return { timers: rang.length ? next : timers, rang }
}

/** Every step's timer, ticking while any of them runs. */
export function useTimers() {
  const [timers, setTimers] = useState<Timers>({})
  const [now, setNow] = useState(() => Date.now())
  const anyRunning = Object.values(timers).some((timer) => timer.endsAt !== null)

  useEffect(() => {
    if (!anyRunning) return
    const handle = window.setInterval(() => {
      const at = Date.now()
      setNow(at)
      setTimers((current) => {
        const result = finish(current, at)
        if (result.rang.length) tap('warn')
        return result.timers
      })
    }, 250)
    return () => window.clearInterval(handle)
  }, [anyRunning])

  return {
    timers,
    now,
    start: (key: number, total: number) => {
      const at = Date.now()
      setNow(at)
      setTimers((current) => startTimer(current, key, total, at))
    },
    pause: (key: number) => setTimers((current) => pauseTimer(current, key, Date.now())),
    reset: (key: number) => setTimers((current) => resetTimer(current, key)),
  }
}
