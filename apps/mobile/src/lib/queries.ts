/* Query keys and hooks for every server read, in one place. */
import { keepPreviousData, useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query'
import { readJson, readPage } from './api'
import type {
  Basket,
  Budget,
  Ingredient,
  ListDetail,
  Movement,
  PriceHistory,
  RecipeDetail,
  RecipeSummary,
  ShoppingLine,
  ShoppingList,
  SpendingMonth,
  Stock,
} from './types'

export type Me = {
  user_id?: number
  display_name: string
  email: string | null
  phone?: string | null
  has_password?: boolean
  is_admin?: boolean
}

export const CATALOG_PAGE = 40

export const keys = {
  me: ['me'] as const,
  stocks: ['pantry', 'stocks'] as const,
  ledger: ['pantry', 'ledger'] as const,
  recipes: ['recipes', 'list'] as const,
  recipe: (id: number) => ['recipes', 'detail', id] as const,
  lines: ['shopping', 'lines'] as const,
  baskets: ['shopping', 'baskets'] as const,
  listBaskets: (listId: number) => ['shopping', 'baskets', listId] as const,
  lists: ['shopping', 'lists'] as const,
  list: (listId: number) => ['shopping', 'list', listId] as const,
  budget: ['shopping', 'budget'] as const,
  spending: ['shopping', 'spending'] as const,
  priceHistory: (ingredientId: number) => ['shopping', 'price', ingredientId] as const,
  catalogAll: ['catalog', 'all'] as const,
  catalogPages: (category: string, q: string) => ['catalog', 'pages', category, q] as const,
  catalogSearch: (q: string) => ['catalog', 'search', q] as const,
}

export const fetchMe = () => readJson<Me>('/api/identity/me')

export const useStocks = () => useQuery({ queryKey: keys.stocks, queryFn: () => readJson<Stock[]>('/api/pantry/stocks') })

export const useLedger = () =>
  useQuery({ queryKey: keys.ledger, queryFn: () => readJson<Movement[]>('/api/pantry/transactions') })

export const useRecipes = () =>
  useQuery({ queryKey: keys.recipes, queryFn: () => readJson<RecipeSummary[]>('/api/recipes') })

export const useRecipe = (id: number) =>
  useQuery({ queryKey: keys.recipe(id), queryFn: () => readJson<RecipeDetail>(`/api/recipes/${id}`) })

export const useLines = () =>
  useQuery({ queryKey: keys.lines, queryFn: () => readJson<ShoppingLine[]>('/api/shopping/lines') })

export const useBaskets = () =>
  useQuery({ queryKey: keys.baskets, queryFn: () => readJson<Basket[]>('/api/shopping/baskets') })

export const useLists = () =>
  useQuery({ queryKey: keys.lists, queryFn: () => readJson<ShoppingList[]>('/api/shopping/lists') })

export const useListDetail = (listId: number | null) =>
  useQuery({
    queryKey: keys.list(listId ?? 0),
    queryFn: () => readJson<ListDetail>(`/api/shopping/lists/${listId}`),
    enabled: listId !== null,
  })

export const useListBaskets = (listId: number | null) =>
  useQuery({
    queryKey: keys.listBaskets(listId ?? 0),
    queryFn: () => readJson<Basket[]>(`/api/shopping/baskets?list_id=${listId}`),
    enabled: listId !== null,
  })

export const useBudget = () => useQuery({ queryKey: keys.budget, queryFn: () => readJson<Budget>('/api/shopping/budget') })

export const useSpending = () =>
  useQuery({ queryKey: keys.spending, queryFn: () => readJson<SpendingMonth[]>('/api/shopping/spending?months=6') })

export const usePriceHistory = (ingredientId: number | null) =>
  useQuery({
    queryKey: keys.priceHistory(ingredientId ?? 0),
    queryFn: () => readJson<PriceHistory>(`/api/shopping/prices/${ingredientId}/history`),
    enabled: ingredientId !== null,
  })

export const useCatalogAll = () =>
  useQuery({
    queryKey: keys.catalogAll,
    queryFn: () => readJson<Ingredient[]>('/api/catalog/ingredients'),
    staleTime: 5 * 60_000,
  })

/** The catalog, a page at a time, filtered on the server. */
export function useCatalogPages(category: string, q: string) {
  return useInfiniteQuery({
    queryKey: keys.catalogPages(category, q),
    initialPageParam: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(CATALOG_PAGE), offset: String(pageParam), sort: 'category' })
      if (category) params.set('category', category)
      if (q) params.set('q', q)
      return readPage<Ingredient>(`/api/catalog/ingredients?${params.toString()}`)
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.rows.length, 0)
      return last.rows.length > 0 && loaded < last.total ? loaded : undefined
    },
  })
}

/** After stock moves, everything that reads stock is out of date. */
export function invalidateKitchen(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ['pantry'] }),
    client.invalidateQueries({ queryKey: ['recipes'] }),
    client.invalidateQueries({ queryKey: ['shopping'] }),
  ])
}
