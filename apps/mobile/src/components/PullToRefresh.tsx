/*
 * Pull-to-refresh for the scrolling screen. Pull down from the top past the
 * threshold and let go to refetch. Touch only; the mouse never triggers it.
 *
 * The indicator is its own component, so the pull only re-renders this small
 * piece (not the whole shell), and it moves with transform, so nothing below
 * it is laid out again while the finger moves.
 */
import { useEffect, useRef, useState, type RefObject } from 'react'
import { IconRefresh } from '../lib/icons'
import { tr } from '../lib/i18n'

const THRESHOLD = 64
const MAX = 96

export function usePullToRefresh(target: RefObject<HTMLElement | null>, onRefresh: () => Promise<unknown>) {
  const [distance, setDistance] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const start = useRef<number | null>(null)
  const latest = useRef({ distance: 0, refreshing: false, onRefresh })

  useEffect(() => {
    latest.current = { distance, refreshing, onRefresh }
  })

  useEffect(() => {
    const node = target.current
    if (!node) return

    function onStart(event: TouchEvent) {
      start.current = node!.scrollTop <= 0 && !latest.current.refreshing ? event.touches[0].clientY : null
    }
    function onMove(event: TouchEvent) {
      if (start.current === null) return
      const pulled = event.touches[0].clientY - start.current
      const next = pulled > 0 ? Math.min(MAX, pulled * 0.5) : 0
      // Scrolling up from the top is not a pull; stop listening until the next touch.
      if (next === 0 && latest.current.distance === 0) {
        if (pulled < 0) start.current = null
        return
      }
      setDistance(next)
    }
    function onEnd() {
      if (start.current === null) return
      start.current = null
      if (latest.current.distance < THRESHOLD) {
        setDistance(0)
        return
      }
      setRefreshing(true)
      setDistance(THRESHOLD * 0.75)
      void latest.current
        .onRefresh()
        .catch(() => {})
        .finally(() => {
          setRefreshing(false)
          setDistance(0)
        })
    }

    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: true })
    node.addEventListener('touchend', onEnd)
    node.addEventListener('touchcancel', onEnd)
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', onEnd)
    }
  }, [target])

  return { distance, refreshing, ready: distance >= THRESHOLD }
}

export function PullIndicator({ distance, refreshing, ready }: { distance: number; refreshing: boolean; ready: boolean }) {
  if (distance === 0 && !refreshing) return null
  return (
    <div
      className="ptr"
      style={{ transform: `translate3d(0, ${distance - 44}px, 0)`, opacity: Math.min(1, distance / THRESHOLD) }}
      data-refreshing={refreshing || undefined}
      data-ready={ready || undefined}
      role={refreshing ? 'status' : undefined}
      aria-label={
        refreshing ? tr('در حال تازه‌سازی', 'Refreshing') : ready ? tr('رها کن تا تازه شود', 'Release to refresh') : undefined
      }
    >
      <IconRefresh size={18} style={{ transform: refreshing ? undefined : `rotate(${distance * 3}deg)` }} />
    </div>
  )
}

export function PullToRefresh({ target, onRefresh }: { target: RefObject<HTMLElement | null>; onRefresh: () => Promise<unknown> }) {
  const pull = usePullToRefresh(target, onRefresh)
  return <PullIndicator {...pull} />
}
