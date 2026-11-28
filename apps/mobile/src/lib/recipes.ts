/* Phase 5 recipe reads and writes: filters, suggestions, cook preview, cook + undo,
 * missing items, favorites/ratings/notes and personal recipes. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { readJson, writeJson } from './api'
import { invalidateKitchen } from './queries'
import { queryClient } from './query'
import type { components } from './api-schema'
import { localizedRecord } from './format'

type Schemas = components['schemas']

export type Suggestion = Schemas['SuggestionOut']
export type CookPreview = Schemas['CookPreviewOut']
export type CookLine = Schemas['CookLineOut']
export type CookEvent = Schemas['CookEventOut']
export type Missing = Schemas['MissingOut']
export type RecipeMeta = Schemas['MetaOut']
export type RecipeInput = Schemas['RecipeIn']
export type RecipeStep = Schemas['StepOut']
export type Nutrition = Schemas['NutritionOut']
export type RecipeSummary = Schemas['RecipeSummaryOut']
export type RecipeFull = Schemas['RecipeOut']

export const TAGS = ['breakfast', 'lunch', 'dinner', 'snack', 'dessert', 'vegetarian', 'vegan', 'quick'] as const
export type Tag = (typeof TAGS)[number]

export const tagLabel: Record<Tag, string> = localizedRecord({
  breakfast: ['صبحانه', 'Breakfast'],
  lunch: ['ناهار', 'Lunch'],
  dinner: ['شام', 'Dinner'],
  snack: ['میان‌وعده', 'Snack'],
  dessert: ['دسر', 'Dessert'],
  vegetarian: ['گیاهی', 'Vegetarian'],
  vegan: ['وگان', 'Vegan'],
  quick: ['سریع', 'Quick'],
})

export type RecipeFilter = {
  q?: string
  max_total_time_min?: number
  difficulty?: 'easy' | 'medium' | 'hard'
  tags?: Tag[]
  only_available?: boolean
  favorites?: boolean
  mine?: boolean
}

/** Query string for a filter; empty values and false flags are left out. */
export function filterQuery(filter: RecipeFilter): string {
  const search = new URLSearchParams()
  if (filter.q?.trim()) search.set('q', filter.q.trim())
  if (filter.max_total_time_min !== undefined) search.set('max_total_time_min', String(filter.max_total_time_min))
  if (filter.difficulty) search.set('difficulty', filter.difficulty)
  for (const tag of filter.tags ?? []) search.append('tags', tag)
  if (filter.only_available) search.set('only_available', 'true')
  if (filter.favorites) search.set('favorites', 'true')
  if (filter.mine) search.set('mine', 'true')
  const text = search.toString()
  return text ? `?${text}` : ''
}

function servingsQuery(servings: number | undefined, extra?: Record<string, string>): string {
  const search = new URLSearchParams(extra)
  if (servings !== undefined) search.set('servings', String(servings))
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const recipeKeys = {
  filtered: (filter: RecipeFilter) => ['recipes', 'filtered', filter] as const,
  detail: (id: number, servings?: number) => ['recipes', 'detail', id, servings ?? 'base'] as const,
  suggestions: (limit: number) => ['recipes', 'suggestions', limit] as const,
  preview: (id: number, servings?: number) => ['recipes', 'preview', id, servings ?? 'base'] as const,
  missing: (id: number, servings?: number) => ['recipes', 'missing', id, servings ?? 'base'] as const,
  cooks: ['recipes', 'cooks'] as const,
}

export const useFilteredRecipes = (filter: RecipeFilter) =>
  useQuery({
    queryKey: recipeKeys.filtered(filter),
    placeholderData: keepPreviousData,
    queryFn: () => readJson<RecipeSummary[]>(`/api/recipes${filterQuery(filter)}`),
  })

export const useRecipeAt = (id: number, servings?: number, enabled = true) =>
  useQuery({
    queryKey: recipeKeys.detail(id, servings),
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () => readJson<RecipeFull>(`/api/recipes/${id}${servingsQuery(servings)}`),
  })

/**
 * Start loading a recipe when the finger lands on it (pointerdown comes well
 * before click on a phone), so the detail screen usually opens on data. Fresh
 * cache entries are left alone.
 */
export function prefetchRecipe(id: number): void {
  const staleTime = 10_000
  void queryClient.prefetchQuery({
    queryKey: recipeKeys.detail(id),
    queryFn: () => readJson<RecipeFull>(`/api/recipes/${id}`),
    staleTime,
  })
  void queryClient.prefetchQuery({
    queryKey: recipeKeys.missing(id),
    queryFn: () => readJson<Missing[]>(`/api/recipes/${id}/missing`),
    staleTime,
  })
}

export const useSuggestions = (limit = 5) =>
  useQuery({
    queryKey: recipeKeys.suggestions(limit),
    queryFn: () => readJson<Suggestion[]>(`/api/recipes/suggestions?limit=${limit}`),
  })

export const useCookPreview = (id: number, servings: number | undefined, enabled: boolean) =>
  useQuery({
    queryKey: recipeKeys.preview(id, servings),
    enabled,
    queryFn: () => readJson<CookPreview>(`/api/recipes/${id}/cook-preview${servingsQuery(servings)}`),
  })

export const useMissing = (id: number, servings?: number, enabled = true) =>
  useQuery({
    queryKey: recipeKeys.missing(id, servings),
    enabled,
    queryFn: () => readJson<Missing[]>(`/api/recipes/${id}/missing${servingsQuery(servings)}`),
  })

export const useCooks = () =>
  useQuery({ queryKey: recipeKeys.cooks, queryFn: () => readJson<CookEvent[]>('/api/recipes/cooks') })

/** Every recipe write; each one refreshes pantry, recipes and shopping. */
export function useRecipeActions() {
  const client = useQueryClient()
  const onSettled = () => invalidateKitchen(client)

  const cook = useMutation({
    onSettled,
    mutationFn: ({ id, servings }: { id: number; servings?: number }) =>
      writeJson<CookEvent>(`/api/recipes/${id}/cook`, { servings: servings ?? null }),
  })
  const undo = useMutation({
    onSettled,
    mutationFn: (eventId: number) => writeJson<CookEvent>(`/api/recipes/cooks/${eventId}/undo`, {}),
  })
  const addMissing = useMutation({
    onSettled,
    mutationFn: ({ id, servings }: { id: number; servings?: number }) =>
      writeJson<Missing[]>(`/api/recipes/${id}/missing/shopping`, { servings: servings ?? null }),
  })
  const setMeta = useMutation({
    onSettled,
    mutationFn: ({ id, patch }: { id: number; patch: { is_favorite?: boolean; rating?: number | null; note?: string | null } }) =>
      writeJson<RecipeMeta>(`/api/recipes/${id}/meta`, patch, 'PATCH'),
  })
  const save = useMutation({
    onSettled,
    mutationFn: ({ id, body }: { id?: number; body: RecipeInput }) =>
      id === undefined
        ? writeJson<RecipeFull>('/api/recipes', body)
        : writeJson<RecipeFull>(`/api/recipes/${id}`, body, 'PUT'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => writeJson(`/api/recipes/${id}`, {}, 'DELETE'),
    // Drop the deleted recipe's own queries first, so the refresh below does not
    // ask the server again for a recipe that no longer exists.
    onSettled: (_data, error, id) => {
      if (!error) {
        const gone = { predicate: (query: { queryKey: readonly unknown[] }) => isRecipeQuery(query.queryKey, id) }
        void client.cancelQueries(gone)
        client.removeQueries(gone)
      }
      return invalidateKitchen(client)
    },
  })

  return { cook, undo, addMissing, setMeta, save, remove }
}

/** Whether a query key reads one recipe's detail, missing list or cook preview. */
export function isRecipeQuery(key: readonly unknown[], id: number): boolean {
  return key[0] === 'recipes' && (key[1] === 'detail' || key[1] === 'missing' || key[1] === 'preview') && key[2] === id
}

/** Persian and Arabic digits (and the Persian decimal mark) as Latin, for numeric inputs. */
export function latinDigits(text: string): string {
  return text
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٫،]/g, '.')
    .trim()
}

/** How many filters beyond the search text are switched on. */
export function activeFilters(filter: RecipeFilter): number {
  return (
    (filter.max_total_time_min !== undefined ? 1 : 0) +
    (filter.difficulty ? 1 : 0) +
    (filter.tags?.length ?? 0) +
    (filter.only_available ? 1 : 0) +
    (filter.favorites ? 1 : 0) +
    (filter.mine ? 1 : 0)
  )
}

/** "1:30" for 90 seconds, "1:00:05" past an hour. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`
}
