/*
 * Live sync: the server streams one `activity` event per change any household
 * member makes. Each event marks the matching screens stale so they refetch,
 * which is how one phone sees the other's change within a second or two.
 */
import type { QueryClient } from '@tanstack/react-query'
import { api, readJson, refreshSession, TOKEN_KEY } from './api'
import { invalidateKitchen } from './queries'

export type ActivityEvent = {
  seq: number
  actor_id: number
  actor_name: string
  area: string
  action: string
  text: string
  at: string
}

const REOPEN_DELAY = 2000

/** Mark stale whatever the change in this area can have touched. */
export function refreshFor(client: QueryClient, area: string): Promise<unknown> {
  const jobs: Promise<unknown>[] = [client.invalidateQueries({ queryKey: ['household'] })]
  if (area === 'pantry' || area === 'recipes' || area === 'shopping') jobs.push(invalidateKitchen(client))
  else if (area) jobs.push(client.invalidateQueries({ queryKey: [area] }))
  return Promise.all(jobs)
}

/** Open the stream; returns a function that closes it. Does nothing without EventSource or a session. */
export function startLiveSync(client: QueryClient, onActivity?: (row: ActivityEvent) => void): () => void {
  if (!localStorage.getItem(TOKEN_KEY) || typeof EventSource === 'undefined') return () => {}
  let after = 0
  let closed = false
  let source: EventSource | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const open = () => {
    if (closed) return
    // Read the token each time: access tokens are short-lived and get rotated by refreshSession.
    const token = localStorage.getItem(TOKEN_KEY)
    if (!token) return
    const params = new URLSearchParams({ token, after: String(after) })
    source = new EventSource(api(`/api/household/stream?${params.toString()}`))
    source.addEventListener('activity', (event) => {
      let row: ActivityEvent
      try {
        row = JSON.parse((event as MessageEvent<string>).data) as ActivityEvent
      } catch {
        return
      }
      // A reconnect can replay rows we already handled.
      if (row.seq <= after) return
      after = row.seq
      void refreshFor(client, row.area)
      onActivity?.(row)
    })
    source.addEventListener('error', () => {
      // The browser retries on its own unless the stream was refused outright.
      if (source?.readyState !== EventSource.CLOSED || closed) return
      // Refused outright is most often an expired access token: refresh, then reopen.
      timer = setTimeout(() => {
        void refreshSession().finally(open)
      }, REOPEN_DELAY)
    })
  }

  // Start from the newest row so connecting doesn't replay the whole history.
  readJson<ActivityEvent[]>('/api/household/activity?limit=1')
    .then((rows) => {
      after = rows[0]?.seq ?? 0
    })
    .catch(() => {})
    .finally(open)

  return () => {
    closed = true
    if (timer) clearTimeout(timer)
    source?.close()
  }
}
