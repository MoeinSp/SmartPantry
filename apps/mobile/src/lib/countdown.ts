import { useEffect, useRef, useState } from 'react'
import { tap } from './native'

/** A countdown (remount it with a new key to restart) and keeps time from the wall clock. */
export function useCountdown(total: number) {
  const [left, setLeft] = useState(total)
  const [running, setRunning] = useState(false)
  const endsAt = useRef(0)


  useEffect(() => {
    if (!running) return
    const tick = () => {
      const rest = Math.max(0, Math.round((endsAt.current - Date.now()) / 1000))
      setLeft(rest)
      if (rest === 0) {
        setRunning(false)
        tap('warn')
      }
    }
    const handle = window.setInterval(tick, 250)
    return () => window.clearInterval(handle)
  }, [running])

  return {
    left,
    running,
    done: total > 0 && left === 0,
    start: () => {
      const from = left > 0 ? left : total
      endsAt.current = Date.now() + from * 1000
      setLeft(from)
      setRunning(true)
    },
    pause: () => setRunning(false),
    reset: () => {
      setRunning(false)
      setLeft(total)
    },
  }
}
