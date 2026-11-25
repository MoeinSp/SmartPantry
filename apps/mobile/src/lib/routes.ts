/*
 * URL <-> View mapping. Every screen has a real path so the Android back
 * button, the browser history and deep links (smartpantry://recipes/3) work.
 * The confirm screen carries its photo drafts in history state, not the URL;
 * opened without that state it is not a valid screen.
 */
import type { Draft, Purpose, View } from './types'

export type ConfirmState = { photoId: number; drafts: Draft[]; note: string }

const purposes: readonly Purpose[] = ['product', 'receipt', 'cook']

export function pathOf(view: View): string {
  switch (view.name) {
    case 'home':
      return '/'
    case 'recipe':
      return `/recipes/${view.id}`
    case 'ingredients':
      return '/pantry/catalog'
    case 'gallery':
      return '/settings/gallery'
    case 'confirm':
      return `/confirm/${view.purpose}`
    default:
      return `/${view.name}`
  }
}

/** History state that has to travel with a view (only confirm has any). */
export function stateOf(view: View): ConfirmState | null {
  return view.name === 'confirm' ? { photoId: view.photoId, drafts: view.drafts, note: view.note } : null
}

function isConfirmState(value: unknown): value is ConfirmState {
  if (typeof value !== 'object' || value === null) return false
  const state = value as Partial<ConfirmState>
  return typeof state.photoId === 'number' && Array.isArray(state.drafts) && typeof state.note === 'string'
}

/** The view for a path, or null when the path is unknown or incomplete. */
export function viewOf(pathname: string, state?: unknown): View | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  switch (path) {
    case '/':
      return { name: 'home' }
    case '/pantry':
      return { name: 'pantry' }
    case '/pantry/catalog':
      return { name: 'ingredients' }
    case '/recipes':
      return { name: 'recipes' }
    case '/shopping':
      return { name: 'shopping' }
    case '/settings':
      return { name: 'settings' }
    case '/settings/gallery':
      return { name: 'gallery' }
  }
  const recipe = /^\/recipes\/(\d+)$/.exec(path)
  if (recipe) return { name: 'recipe', id: Number(recipe[1]) }
  const confirm = /^\/confirm\/([a-z]+)$/.exec(path)
  if (confirm && purposes.includes(confirm[1] as Purpose) && isConfirmState(state)) {
    return { name: 'confirm', purpose: confirm[1] as Purpose, ...state }
  }
  return null
}

/** Deep links arrive as smartpantry://recipes/3 or as an https link to the app. */
export function pathFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'smartpantry:') {
      const parts = [parsed.host, parsed.pathname.replace(/^\/+/, '')].filter(Boolean)
      return `/${parts.join('/')}`
    }
    return parsed.pathname
  } catch {
    return null
  }
}
