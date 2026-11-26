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
    case 'recipe-edit':
      return view.id === undefined ? '/recipes/new' : `/recipes/${view.id}/edit`
    case 'cook':
      return view.servings === undefined ? `/recipes/${view.id}/cook` : `/recipes/${view.id}/cook/${view.servings}`
    case 'ingredients':
      return '/pantry/catalog'
    case 'stock':
      return `/pantry/items/${view.id}`
    case 'history':
      return '/pantry/history'
    case 'locations':
      return '/pantry/locations'
    case 'gallery':
      return '/settings/gallery'
    case 'household':
      return view.code ? `/join/${encodeURIComponent(view.code)}` : '/settings/household'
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
    case '/pantry/history':
      return { name: 'history' }
    case '/pantry/locations':
      return { name: 'locations' }
    case '/recipes':
      return { name: 'recipes' }
    case '/recipes/new':
      return { name: 'recipe-edit' }
    case '/shopping':
      return { name: 'shopping' }
    case '/settings':
      return { name: 'settings' }
    case '/settings/gallery':
      return { name: 'gallery' }
    case '/planner':
      return { name: 'planner' }
    case '/assistant':
      return { name: 'assistant' }
  }
  if (path === '/settings/household') return { name: 'household' }
  // Invite links: smartpantry://join/CODE or https://…/join/CODE
  const join = /^\/join\/([A-Za-z0-9_-]{4,32})$/.exec(path)
  if (join) return { name: 'household', code: join[1] }
  const stock = /^\/pantry\/items\/(\d+)$/.exec(path)
  if (stock) return { name: 'stock', id: Number(stock[1]) }
  const recipe = /^\/recipes\/(\d+)$/.exec(path)
  if (recipe) return { name: 'recipe', id: Number(recipe[1]) }
  const editing = /^\/recipes\/(\d+)\/edit$/.exec(path)
  if (editing) return { name: 'recipe-edit', id: Number(editing[1]) }
  const cooking = /^\/recipes\/(\d+)\/cook(?:\/(\d+))?$/.exec(path)
  if (cooking) {
    const servings = cooking[2] === undefined ? undefined : Number(cooking[2])
    return servings === undefined || servings < 1 ? { name: 'cook', id: Number(cooking[1]) } : { name: 'cook', id: Number(cooking[1]), servings }
  }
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
