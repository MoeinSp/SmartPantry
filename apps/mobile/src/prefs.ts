import { useEffect, useState } from 'react'

export type ThemeChoice = 'light' | 'dark' | 'system'
export type AccentChoice = 'pomegranate' | 'basil' | 'saffron' | 'plum'
export type DigitStyle = 'fa' | 'latn'
export type TypeScale = 'normal' | 'large' | 'huge'
export type Density = 'comfortable' | 'compact'
export type MotionChoice = 'full' | 'reduce'

export type Prefs = {
  theme: ThemeChoice
  accent: AccentChoice
  digits: DigitStyle
  scale: TypeScale
  density: Density
  motion: MotionChoice
  confirmCook: boolean
  showLowStock: boolean
  showPrices: boolean
}

const KEY = 'smartpantry.prefs'

export const defaultPrefs: Prefs = {
  theme: 'light',
  accent: 'pomegranate',
  digits: 'fa',
  scale: 'normal',
  density: 'comfortable',
  motion: 'full',
  confirmCook: true,
  showLowStock: true,
  showPrices: true,
}

const listeners = new Set<() => void>()

export const accents: { id: AccentChoice; label: string }[] = [
  { id: 'pomegranate', label: 'انار' },
  { id: 'basil', label: 'ریحان' },
  { id: 'saffron', label: 'زعفران' },
  { id: 'plum', label: 'آلوچه' },
]

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultPrefs
    const parsed = JSON.parse(raw) as Partial<Prefs>
    return { ...defaultPrefs, ...parsed }
  } catch {
    return defaultPrefs
  }
}

const SYNC_KEY = 'smartpantry.prefs.sync'

/** What this device knows about the server copy: the version it last saw and edits not yet sent. */
export type SyncState = { version: number; pending: Partial<Prefs> }

export function loadSyncState(): SyncState {
  try {
    const raw = localStorage.getItem(SYNC_KEY)
    if (!raw) return { version: 0, pending: {} }
    const parsed = JSON.parse(raw) as Partial<SyncState>
    return { version: Number(parsed.version) || 0, pending: parsed.pending ?? {} }
  } catch {
    return { version: 0, pending: {} }
  }
}

export function saveSyncState(state: SyncState) {
  localStorage.setItem(SYNC_KEY, JSON.stringify(state))
}

export function resetSyncState() {
  localStorage.removeItem(SYNC_KEY)
}

let onLocalChange: (() => void) | null = null

/** The sync module registers here to hear about edits made on this device. */
export function setLocalChangeHandler(handler: (() => void) | null) {
  onLocalChange = handler
}

function store(next: Prefs) {
  localStorage.setItem(KEY, JSON.stringify(next))
  applyPrefs(next)
  listeners.forEach((listener) => listener())
}

export function savePrefs(next: Prefs) {
  const before = loadPrefs()
  const changed = (Object.keys(next) as (keyof Prefs)[]).filter((key) => next[key] !== before[key])
  if (changed.length) {
    const state = loadSyncState()
    const pending: Partial<Prefs> = { ...state.pending }
    for (const key of changed) (pending as Record<string, unknown>)[key] = next[key]
    saveSyncState({ ...state, pending })
  }
  store(next)
  if (changed.length) onLocalChange?.()
}

/** Keys from the server that this app knows, with a value of the right type. */
export function knownPrefs(raw: Record<string, unknown>): Partial<Prefs> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(defaultPrefs) as (keyof Prefs)[]) {
    if (key in raw && typeof raw[key] === typeof defaultPrefs[key]) out[key] = raw[key]
  }
  return out as Partial<Prefs>
}

/** Take the server copy as the truth, keeping any edits this device has not sent yet. */
export function adoptServerPrefs(raw: Record<string, unknown>, version: number) {
  const state = loadSyncState()
  saveSyncState({ ...state, version })
  store({ ...defaultPrefs, ...knownPrefs(raw), ...state.pending })
}

export function subscribePrefs(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function applyPrefs(prefs: Prefs) {
  const root = document.documentElement
  const theme = prefs.theme === 'system' ? systemTheme() : prefs.theme
  root.dataset.theme = theme
  root.dataset.accent = prefs.accent
  root.dataset.scale = prefs.scale
  root.dataset.density = prefs.density
  root.dataset.motion = prefs.motion
  root.style.colorScheme = theme
}

function systemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function watchSystemTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const onChange = () => {
    const prefs = loadPrefs()
    if (prefs.theme === 'system') {
      applyPrefs(prefs)
      listeners.forEach((listener) => listener())
    }
  }
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function usePrefs(): Prefs {
  const [prefs, setPrefs] = useState(loadPrefs)
  useEffect(() => {
    const unsubscribe = subscribePrefs(() => setPrefs(loadPrefs()))
    return () => {
      unsubscribe()
    }
  }, [])
  return prefs
}