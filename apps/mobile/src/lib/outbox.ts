/*
 * Offline queue for writes. When there is no network a write is stored in
 * IndexedDB and sent, in order, once the device is back online. A write the
 * server rejects (e.g. not enough stock any more) is dropped and reported;
 * a network failure or an expired session leaves it queued.
 */
import { useSyncExternalStore } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { del, get, set } from 'idb-keyval'
import { SESSION_ERROR, sendJson } from './api'

export type Pending = {
  id: string
  path: string
  body: unknown
  /** Shown to the user if the write is later rejected. */
  label: string
  at: number
}

export type FlushResult = { sent: number; dropped: Pending[] }

const KEY = 'smartpantry.outbox'

let items: Pending[] = []
let syncing = false
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function load(): Promise<void> {
  loading ??= get<Pending[]>(KEY)
    .then((stored) => {
      items = stored ?? []
      emit()
    })
    .catch(() => {})
  return loading
}

async function save() {
  await set(KEY, items).catch(() => {})
  emit()
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** A failure that should keep the write queued rather than drop it. */
function isTransient(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof Error && error.message === SESSION_ERROR)
}

export async function enqueue(path: string, body: unknown, label: string): Promise<void> {
  await load()
  items = [...items, { id: newId(), path, body, label, at: Date.now() }]
  await save()
}

/** Send the write now, or queue it when offline. */
export async function sendOrQueue(path: string, body: unknown, label: string): Promise<'sent' | 'queued'> {
  if (!onlineManager.isOnline()) {
    await enqueue(path, body, label)
    return 'queued'
  }
  try {
    await sendJson(path, body)
    return 'sent'
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    await enqueue(path, body, label)
    return 'queued'
  }
}

/** Send what is queued, oldest first. Stops at the first network failure. */
export async function flush(): Promise<FlushResult> {
  await load()
  const result: FlushResult = { sent: 0, dropped: [] }
  if (syncing || items.length === 0) return result
  syncing = true
  emit()
  try {
    while (items.length > 0) {
      const head = items[0]
      try {
        await sendJson(head.path, head.body)
        result.sent += 1
      } catch (error) {
        if (isTransient(error)) break
        result.dropped.push(head)
      }
      items = items.slice(1)
      await save()
    }
  } finally {
    syncing = false
    emit()
  }
  return result
}

export async function clearOutbox(): Promise<void> {
  items = []
  loading = Promise.resolve()
  await del(KEY).catch(() => {})
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  void load()
  return () => {
    listeners.delete(listener)
  }
}

const readItems = () => items
const readSyncing = () => syncing

export function useOutbox(): { pending: Pending[]; syncing: boolean } {
  const pending = useSyncExternalStore(subscribe, readItems, readItems)
  const busy = useSyncExternalStore(subscribe, readSyncing, readSyncing)
  return { pending, syncing: busy }
}
