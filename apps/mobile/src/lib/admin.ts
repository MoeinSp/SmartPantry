/*
 * Admin panel data: /api/admin, for accounts with is_admin. Prices are stored
 * per catalog unit (toman per gram for rice); the panel shows and takes them
 * per kilo, litre or piece, which is how shops label them.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { readJson, writeJson } from './api'
import { latinDigits } from './recipes'

export type Overview = {
  users_total: number
  users_today: number
  users_week: number
  users_month: number
  users_with_phone: number
  active_week: number
  households: number
  stock_batches: number
  purchases_month: number
  cooks_month: number
  custom_recipes: number
  custom_ingredients: number
  shared_ingredients: number
  stores: number
  prices: number
}

export type AdminStore = { store_id: number; name: string; chain_brand: string | null; price_count: number }

export type PriceRow = {
  ingredient_id: number
  name_fa: string
  name_en: string | null
  category: string
  unit: string
  unit_price: string | null
}

export type AdminIngredient = {
  ingredient_id: number
  name_fa: string
  name_en: string | null
  category: string
  unit: string
  calories_per_unit: string | null
  protein_per_unit: string | null
  default_shelf_life_days: number | null
  photo_id: number | null
}

export type IngredientInput = {
  name_fa: string
  name_en: string | null
  category: string
  unit: string
  calories_per_unit: string | null
  protein_per_unit: string | null
  default_shelf_life_days: number | null
}

export type AdminUser = {
  user_id: number
  email: string | null
  phone: string | null
  display_name: string
  is_admin: boolean
  created_at: string | null
}

export const adminKeys = {
  all: ['admin'] as const,
  overview: ['admin', 'overview'] as const,
  stores: ['admin', 'stores'] as const,
  prices: (storeId: number) => ['admin', 'prices', storeId] as const,
  ingredients: ['admin', 'ingredients'] as const,
  users: (q: string, limit: number) => ['admin', 'users', q, limit] as const,
}

export const useOverview = () =>
  useQuery({ queryKey: adminKeys.overview, queryFn: () => readJson<Overview>('/api/admin/overview') })

export const useAdminStores = () =>
  useQuery({ queryKey: adminKeys.stores, queryFn: () => readJson<AdminStore[]>('/api/admin/stores') })

export const useStorePrices = (storeId: number | null) =>
  useQuery({
    queryKey: adminKeys.prices(storeId ?? 0),
    queryFn: () => readJson<PriceRow[]>(`/api/admin/stores/${storeId}/prices`),
    enabled: storeId !== null,
  })

export const useAdminIngredients = () =>
  useQuery({ queryKey: adminKeys.ingredients, queryFn: () => readJson<AdminIngredient[]>('/api/admin/ingredients') })

export const useAdminUsers = (q: string, limit: number) =>
  useQuery({
    queryKey: adminKeys.users(q, limit),
    queryFn: () =>
      readJson<{ items: AdminUser[]; total: number }>(
        `/api/admin/users?${new URLSearchParams({ q, limit: String(limit) }).toString()}`,
      ),
    placeholderData: (previous) => previous,
  })

/** Every admin write refreshes the panel, and the app's own copies of what it changed. */
function useSettle() {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: adminKeys.all })
    void client.invalidateQueries({ queryKey: ['catalog'] })
    void client.invalidateQueries({ queryKey: ['shopping'] })
  }
}

export function useAdminActions() {
  const onSuccess = useSettle()
  return {
    addStore: useMutation({
      mutationFn: (body: { name: string; chain_brand: string | null }) => writeJson<AdminStore>('/api/admin/stores', body),
      onSuccess,
    }),
    updateStore: useMutation({
      mutationFn: ({ id, ...body }: { id: number; name: string; chain_brand: string | null }) =>
        writeJson<AdminStore>(`/api/admin/stores/${id}`, body, 'PATCH'),
      onSuccess,
    }),
    deleteStore: useMutation({
      mutationFn: (id: number) => writeJson<unknown>(`/api/admin/stores/${id}`, {}, 'DELETE'),
      onSuccess,
    }),
    savePrices: useMutation({
      mutationFn: ({ storeId, prices }: { storeId: number; prices: { ingredient_id: number; unit_price: string | null }[] }) =>
        writeJson<{ saved: number; removed: number }>(`/api/admin/stores/${storeId}/prices`, { prices }, 'PUT'),
      onSuccess,
    }),
    addIngredient: useMutation({
      mutationFn: (body: IngredientInput) => writeJson<AdminIngredient>('/api/admin/ingredients', body),
      onSuccess,
    }),
    updateIngredient: useMutation({
      mutationFn: ({ id, ...body }: IngredientInput & { id: number }) =>
        writeJson<AdminIngredient>(`/api/admin/ingredients/${id}`, body, 'PUT'),
      onSuccess,
    }),
    setAdmin: useMutation({
      mutationFn: ({ id, isAdmin }: { id: number; isAdmin: boolean }) =>
        writeJson<AdminUser>(`/api/admin/users/${id}`, { is_admin: isAdmin }, 'PATCH'),
      onSuccess,
    }),
    deleteUser: useMutation({
      mutationFn: (id: number) => writeJson<unknown>(`/api/admin/users/${id}`, {}, 'DELETE'),
      onSuccess,
    }),
  }
}

/* ---------- prices: shown per kilo / litre / piece ---------- */

/** How many catalog units one shown unit holds: 1000 g in a kilo, 1000 ml in a litre. */
export function priceFactor(unit: string): number {
  return unit === 'g' || unit === 'ml' ? 1000 : 1
}

/** The unit a price is shown for. */
export function priceUnit(unit: string): 'kg' | 'l' | 'pcs' {
  if (unit === 'g' || unit === 'kg') return 'kg'
  if (unit === 'ml' || unit === 'l') return 'l'
  return 'pcs'
}

/** A stored price (per catalog unit) as the number shown in the panel. */
export function shownPrice(unitPrice: string | null, unit: string): string {
  if (unitPrice === null) return ''
  const value = Number(unitPrice) * priceFactor(unit)
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : ''
}

/**
 * What the panel's field means for the API: a price per catalog unit with at
 * most two decimals, null for an emptied field, or undefined when it is not a
 * usable number.
 */
export function storedPrice(text: string, unit: string): string | null | undefined {
  const clean = latinDigits(text.replace(/[٬,\s]/g, ''))
  if (clean === '') return null
  const value = Number(clean)
  if (!Number.isFinite(value) || value < 0) return undefined
  return String(Math.round((value / priceFactor(unit)) * 100) / 100)
}

/* ---------- CSV in and out ---------- */

/** One store's prices as CSV, per shown unit, ready to edit in Excel. */
export function pricesCsv(rows: PriceRow[]): string {
  const lines = rows.map((row) =>
    [row.ingredient_id, quote(row.name_fa), priceUnit(row.unit), shownPrice(row.unit_price, row.unit)].join(','),
  )
  // A byte-order mark so Excel reads the Persian names as UTF-8.
  return '﻿' + ['ingredient_id,name,per,price', ...lines].join('\r\n') + '\r\n'
}

function quote(text: string): string {
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export type CsvRead = {
  /** ingredient id -> the price text from the file ('' clears it). */
  prices: Map<number, string>
  /** 1-based line numbers that named no known ingredient. */
  unknown: number[]
}

/**
 * Reads ingredient_id,name,per,price lines (the export's own shape). A line is
 * matched by its id, or by its Persian name when the id column is empty.
 */
export function readPricesCsv(text: string, rows: PriceRow[]): CsvRead {
  const ids = new Set(rows.map((row) => row.ingredient_id))
  const byName = new Map(rows.map((row) => [row.name_fa.trim(), row.ingredient_id]))
  const prices = new Map<number, string>()
  const unknown: number[] = []
  text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .forEach((line, index) => {
      if (!line.trim() || index === 0 && /ingredient_id/i.test(line)) return
      const cells = splitCsv(line)
      const idText = latinDigits(cells[0] ?? '')
      const id = idText ? Number(idText) : byName.get((cells[1] ?? '').trim())
      if (id === undefined || !ids.has(id)) {
        unknown.push(index + 1)
        return
      }
      prices.set(id, (cells[3] ?? '').trim())
    })
  return { prices, unknown }
}

function splitCsv(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      cells.push(cell)
      cell = ''
    } else cell += char
  }
  cells.push(cell)
  return cells
}
