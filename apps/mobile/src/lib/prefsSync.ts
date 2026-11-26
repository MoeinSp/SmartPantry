import { readJson, TOKEN_KEY, writeJson } from './api'
import {
  adoptServerPrefs,
  defaultPrefs,
  loadPrefs,
  loadSyncState,
  resetSyncState,
  samePref,
  saveSyncState,
  setLocalChangeHandler,
  type Prefs,
} from '../prefs'

type ServerPrefs = { prefs: Record<string, unknown>; version: number; conflict: boolean }

const DEVICE_KEY = 'smartpantry.device'
const PATH = '/api/identity/prefs'
const PUSH_DELAY = 600

let timer: ReturnType<typeof setTimeout> | null = null
let running: Promise<void> | null = null

/** A stable, anonymous name for this install, so the change ledger can tell devices apart. */
export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY)
  if (!id) {
    id = `d-${Math.random().toString(36).slice(2, 10)}`
    localStorage.setItem(DEVICE_KEY, id)
  }
  return id
}

function signedIn() {
  return Boolean(localStorage.getItem(TOKEN_KEY))
}

function hasPending() {
  return Object.keys(loadSyncState().pending).length > 0
}

/** Settings changed before sync existed: send what differs from the defaults once. */
function seedFromLocal() {
  const prefs = loadPrefs()
  const pending: Partial<Prefs> = {}
  for (const key of Object.keys(defaultPrefs) as (keyof Prefs)[]) {
    if (!samePref(prefs[key], defaultPrefs[key])) (pending as Record<string, unknown>)[key] = prefs[key]
  }
  saveSyncState({ ...loadSyncState(), pending })
}

async function push(): Promise<void> {
  const state = loadSyncState()
  const sent = state.pending
  if (!Object.keys(sent).length) return
  const server = await writeJson<ServerPrefs>(
    PATH,
    { changes: sent, base_version: state.version, device: deviceId() },
    'PATCH',
  )
  // Drop only what was sent and not edited again while the request was out.
  const now = loadSyncState()
  const pending: Record<string, unknown> = { ...now.pending }
  for (const [key, value] of Object.entries(sent)) {
    if (samePref(pending[key], value)) delete pending[key]
  }
  saveSyncState({ version: now.version, pending: pending as Partial<Prefs> })
  adoptServerPrefs(server.prefs, server.version)
}

async function pull(): Promise<void> {
  if (hasPending()) return push()
  const server = await readJson<ServerPrefs>(PATH)
  if (server.version === 0 && loadSyncState().version === 0) {
    seedFromLocal()
    if (hasPending()) return push()
  }
  if (hasPending()) return push()
  adoptServerPrefs(server.prefs, server.version)
}

function once(work: () => Promise<void>): Promise<void> {
  // `running` never rejects, so a failed sync can't leak an unhandled rejection into the next one.
  const next = (running ?? Promise.resolve()).then(work)
  const settled = next.then(
    () => {},
    () => {},
  )
  running = settled
  void settled.then(() => {
    if (running === settled) running = null
  })
  return next
}

/** Fetch the server copy (or send local edits first). Offline failures leave edits queued. */
export function syncPrefs(): Promise<void> {
  if (!signedIn()) return Promise.resolve()
  return once(pull)
}

export function schedulePush() {
  if (!signedIn()) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    once(push).catch(() => {})
  }, PUSH_DELAY)
}

/** Start listening for local edits, reconnects and the app coming back to the front. */
export function startPrefsSync(): () => void {
  setLocalChangeHandler(schedulePush)
  const resync = () => {
    syncPrefs().catch(() => {})
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible') resync()
  }
  window.addEventListener('online', resync)
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    setLocalChangeHandler(null)
    window.removeEventListener('online', resync)
    document.removeEventListener('visibilitychange', onVisible)
    if (timer) clearTimeout(timer)
    timer = null
  }
}

/** On sign-out the next account must not inherit this one's version or queued edits. */
export function forgetPrefsSync() {
  if (timer) clearTimeout(timer)
  timer = null
  resetSyncState()
}
