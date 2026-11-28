/*
 * Settings as a side drawer. It sits on the reading-start edge (right in
 * Persian, left in English) and opens three ways: the gear button, a drag from
 * that screen edge, or the /settings route. It closes by dragging it back,
 * tapping the scrim, Escape, or the Android back button (all of which go back
 * in history, so the route stays the single source of truth).
 *
 * While a finger drags, only `transform` on the panel and `opacity` on the
 * scrim change, written straight to the DOM once per animation frame; React
 * does not render during the gesture.
 */
import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { tr } from '../lib/i18n'

/** Width of the touch strip on the edge that starts the open gesture. */
export const EDGE_WIDTH = 20
/** Movement before a touch counts as a drag (or as a scroll). */
const SLOP = 8

type Gesture = {
  id: number
  x0: number
  y0: number
  /** Progress (0 closed … 1 open) when the finger went down. */
  from: number
  mode: 'pending' | 'drag' | 'none'
  lastX: number
  lastT: number
  /** Inward speed in px/ms (positive opens). */
  speed: number
  width: number
}

function isRtl(): boolean {
  return document.documentElement.dir !== 'ltr'
}

export function SettingsDrawer({
  open,
  enabled,
  onOpen,
  onClose,
  children,
}: {
  open: boolean
  /** Whether the edge gesture is available (off while a sheet, search or cooking mode is up). */
  enabled: boolean
  onOpen: () => void
  onClose: () => void
  children: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const frame = useRef(0)
  const pendingProgress = useRef(0)
  const suppressClick = useRef(false)
  const latest = useRef({ open, onOpen, onClose })

  useEffect(() => {
    latest.current = { open, onOpen, onClose }
  })

  function setState(state: 'open' | 'closed' | 'drag') {
    const node = root.current
    if (!node) return
    node.dataset.state = state
    if (state === 'closed') {
      node.setAttribute('inert', '')
      node.setAttribute('aria-hidden', 'true')
    } else {
      node.removeAttribute('inert')
      node.removeAttribute('aria-hidden')
    }
  }

  function paint(progress: number) {
    pendingProgress.current = progress
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const p = pendingProgress.current
      const width = panel.current?.offsetWidth ?? 0
      const offset = (1 - p) * width * (isRtl() ? 1 : -1)
      if (panel.current) panel.current.style.transform = `translate3d(${offset}px,0,0)`
      if (scrim.current) scrim.current.style.opacity = String(p)
    })
  }

  /** Hand the end of the movement back to the CSS transition. */
  function settle(toOpen: boolean) {
    if (frame.current) cancelAnimationFrame(frame.current)
    frame.current = 0
    setState(toOpen ? 'open' : 'closed')
    if (panel.current) panel.current.style.transform = ''
    if (scrim.current) scrim.current.style.opacity = ''
    if (toOpen) {
      panel.current?.focus({ preventScroll: true })
      if (!latest.current.open) latest.current.onOpen()
    } else if (latest.current.open) latest.current.onClose()
  }

  // The route opens and closes the drawer; a gesture in flight wins until it lets go.
  useLayoutEffect(() => {
    if (gesture.current?.mode === 'drag') return
    setState(open ? 'open' : 'closed')
    if (open) panel.current?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') latest.current.onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  function begin(event: ReactPointerEvent, from: number) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    gesture.current = {
      id: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      from,
      mode: 'pending',
      lastX: event.clientX,
      lastT: event.timeStamp,
      speed: 0,
      width: panel.current?.offsetWidth || 320,
    }
  }

  function move(event: ReactPointerEvent) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    const sign = isRtl() ? -1 : 1 // inward is leftwards in RTL
    const dx = event.clientX - g.x0
    const dy = event.clientY - g.y0
    if (g.mode === 'pending') {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return
      // Horizontal and in the direction the drawer can still go, or it is not ours.
      const inward = dx * sign > 0
      const horizontal = Math.abs(dx) > Math.abs(dy) * 1.2
      const possible = g.from === 0 ? inward : !inward
      if (!horizontal || !possible) {
        g.mode = 'none'
        return
      }
      g.mode = 'drag'
      g.x0 = event.clientX // start from here, so the panel does not jump by the slop
      ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
      setState('drag')
    }
    if (g.mode !== 'drag') return
    const dt = Math.max(1, event.timeStamp - g.lastT)
    g.speed = ((event.clientX - g.lastX) * sign) / dt
    g.lastX = event.clientX
    g.lastT = event.timeStamp
    const progress = Math.min(1, Math.max(0, g.from + ((event.clientX - g.x0) * sign) / g.width))
    paint(progress)
  }

  function end(event: ReactPointerEvent, cancelled = false) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    gesture.current = null
    if (g.mode !== 'drag') return
    suppressClick.current = true
    setTimeout(() => {
      suppressClick.current = false
    }, 0)
    const sign = isRtl() ? -1 : 1
    const progress = Math.min(1, Math.max(0, g.from + ((event.clientX - g.x0) * sign) / g.width))
    // A finger that stopped before lifting is placing the drawer, not flinging it.
    const rested = event.timeStamp - g.lastT > 80
    const fling = !rested && Math.abs(g.speed) > 0.4
    // Moving 40% of the way in either direction commits; less springs back.
    const toOpen = cancelled ? g.from === 1 : fling ? g.speed > 0 : g.from === 1 ? progress > 0.6 : progress > 0.4
    settle(toOpen)
  }

  /** A tap on the edge strip belongs to whatever sits under it. */
  function forwardTap(event: ReactPointerEvent) {
    const g = gesture.current
    if (!g || g.mode !== 'pending') return
    const strip = event.currentTarget as HTMLElement
    strip.style.pointerEvents = 'none'
    const below = document.elementFromPoint(event.clientX, event.clientY)
    strip.style.pointerEvents = ''
    if (below instanceof HTMLElement) {
      below.focus?.({ preventScroll: true })
      below.click()
    }
  }

  return (
    <>
      {enabled && !open ? (
        <div
          className="drawer-edge"
          aria-hidden="true"
          data-testid="drawer-edge"
          style={{ width: EDGE_WIDTH }}
          onPointerDown={(event) => begin(event, 0)}
          onPointerMove={move}
          onPointerUp={(event) => {
            forwardTap(event)
            end(event)
          }}
          onPointerCancel={(event) => end(event, true)}
        />
      ) : null}
      <div
        ref={root}
        className="drawer"
        data-state="closed"
        aria-hidden="true"
        onPointerDown={(event) => begin(event, 1)}
        onPointerMove={move}
        onPointerUp={(event) => end(event)}
        onPointerCancel={(event) => end(event, true)}
        onClickCapture={(event) => {
          if (suppressClick.current) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
      >
        <div ref={scrim} className="drawer-scrim" onClick={() => latest.current.onClose()} />
        <div
          ref={panel}
          className="drawer-panel"
          role="dialog"
          aria-modal="true"
          aria-label={tr('تنظیمات', 'Settings')}
          tabIndex={-1}
        >
          {children}
        </div>
      </div>
    </>
  )
}
