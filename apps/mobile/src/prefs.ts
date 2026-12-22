import { useEffect, useState } from 'react'
import { setLanguage, tr } from './lib/i18n'

export type ThemeChoice = 'light' | 'dark' | 'system'
/** 'modern' is the default look; 'bloom' is the gradient style. (The old 'classic' style was retired in 1.5 and maps to 'modern'.) */
export type AppStyle = 'modern' | 'bloom'
export type AccentChoice = 'pomegranate' | 'basil' | 'saffron' | 'plum'
export type DigitStyle = 'fa' | 'latn'
export type TypeScale = 'normal' | 'large' | 'huge'
export type Density = 'comfortable' | 'compact'
export type MotionChoice = 'full' | 'reduce'

export type Language = 'fa' | 'en'
export type CalendarChoice = 'shamsi' | 'gregorian'
export type Currency = 'toman' | 'rial'
export type ConsumeOrder = 'fefo' | 'manual'
export type Detail = 'short' | 'full'
export type Channel = 'stable' | 'beta'
export type Diet = 'vegetarian' | 'vegan' | 'gluten' | 'lactose' | 'nuts' | 'halal'

export type Prefs = {
  theme: ThemeChoice
  style: AppStyle
  accent: AccentChoice
  digits: DigitStyle
  scale: TypeScale
  density: Density
  motion: MotionChoice
  confirmCook: boolean
  showLowStock: boolean
  showPrices: boolean
  // Language and region
  language: Language
  calendar: CalendarChoice
  currency: Currency
  // Pantry
  defaultLocation: number
  expiryWarnDays: number
  consumeOrder: ConsumeOrder
  // Cooking
  defaultServings: number
  keepAwake: boolean
  diets: Diet[]
  // Notifications
  notifyExpiry: boolean
  notifyShopping: boolean
  /** Kept for the server copy; needs push messages, so settings does not offer it yet. */
  notifyHousehold: boolean
  notifyWeekly: boolean
  quietFrom: string
  quietTo: string
  // Assistant
  assistantOn: boolean
  assistantDetail: Detail
  assistantConfirm: boolean
  // About
  channel: Channel
  onboarded: boolean
}

const KEY = 'smartpantry.prefs'

export const defaultPrefs: Prefs = {
  theme: 'light',
  style: 'modern',
  accent: 'pomegranate',
  digits: 'fa',
  scale: 'normal',
  density: 'comfortable',
  motion: 'full',
  confirmCook: true,
  showLowStock: true,
  showPrices: true,
  language: 'fa',
  calendar: 'shamsi',
  currency: 'toman',
  defaultLocation: 0,
  expiryWarnDays: 3,
  consumeOrder: 'fefo',
  defaultServings: 2,
  keepAwake: true,
  diets: [],
  notifyExpiry: true,
  notifyShopping: true,
  notifyHousehold: true,
  notifyWeekly: false,
  quietFrom: '22:00',
  quietTo: '08:00',
  assistantOn: true,
  assistantDetail: 'short',
  assistantConfirm: true,
  channel: 'stable',
  // Existing installs already know the app; new ones are set by the gate after sign-up.
  onboarded: true,
}

/** Two prefs values are the same setting (arrays compare by content). */
export function samePref(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

const listeners = new Set<() => void>()

/** Accent names follow the current language (the getter is read at render time). */
function accent(id: AccentChoice, fa: string, en: string): { id: AccentChoice; label: string } {
  return {
    id,
    get label() {
      return tr(fa, en)
    },
  }
}

export const accents: { id: AccentChoice; label: string }[] = [
  accent('pomegranate', 'انار', 'Pomegranate'),
  accent('basil', 'ریحان', 'Basil'),
  accent('saffron', 'زعفران', 'Saffron'),
  accent('plum', 'آلوچه', 'Plum'),
]

/** Values saved by older versions, brought up to date. */
function normalizePrefs(prefs: Prefs): Prefs {
  return prefs.style === 'modern' || prefs.style === 'bloom' ? prefs : { ...prefs, style: 'modern' }
}

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultPrefs
    const parsed = JSON.parse(raw) as Partial<Prefs>
    return normalizePrefs({ ...defaultPrefs, ...parsed })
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
  const changed = (Object.keys(next) as (keyof Prefs)[]).filter((key) => !samePref(next[key], before[key]))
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
    if (!(key in raw)) continue
    const value = raw[key]
    const fallback = defaultPrefs[key]
    const fits = Array.isArray(fallback) ? Array.isArray(value) : typeof value === typeof fallback && !Array.isArray(value)
    if (fits) out[key] = value
  }
  if ('style' in out && out.style !== 'bloom') out.style = 'modern'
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
  root.dataset.style = prefs.style === 'bloom' ? 'bloom' : 'modern'
  root.dataset.accent = prefs.accent
  root.dataset.scale = prefs.scale
  root.dataset.density = prefs.density
  root.dataset.motion = prefs.motion
  setLanguage(prefs.language)
  root.lang = prefs.language
  root.dir = prefs.language === 'en' ? 'ltr' : 'rtl'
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