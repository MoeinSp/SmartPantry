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

export function savePrefs(next: Prefs) {
  localStorage.setItem(KEY, JSON.stringify(next))
  applyPrefs(next)
  listeners.forEach((listener) => listener())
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