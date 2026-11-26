import { lazy, type ComponentType } from 'react'

/*
 * Screens are split into their own chunks so the first paint stays small, but
 * waiting for a chunk on every first visit made page switches stutter: the old
 * screen left, an empty stage showed, then the new one popped in. Each lazy
 * view here can be preloaded, and preloadViews() fetches all of them in the
 * background right after sign-in so later switches are instant.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = ComponentType<any>

const preloaders: Array<() => Promise<unknown>> = []

export function lazyView<T extends AnyComponent>(load: () => Promise<T>) {
  let pending: Promise<{ default: T }> | null = null
  const preload = () => {
    pending ??= load()
      .then((component) => ({ default: component }))
      .catch((error: unknown) => {
        // Let a later visit try again (e.g. after the network comes back).
        pending = null
        throw error
      })
    return pending
  }
  preloaders.push(preload)
  return Object.assign(lazy(preload), { preload })
}

let started = false

function whenIdle(run: () => void) {
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback
  if (idle) idle(run, { timeout: 1500 })
  else setTimeout(run, 200)
}

/** Fetch every screen's chunk in the background, one after another, when the app is idle. */
export function preloadViews(): void {
  if (started) return
  started = true
  const queue = [...preloaders]
  const next = () => {
    const preload = queue.shift()
    if (!preload) return
    preload()
      .catch(() => undefined)
      .finally(() => whenIdle(next))
  }
  whenIdle(next)
}
