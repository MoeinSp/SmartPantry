/* Pantry Pro: locations, batches, history, usage, waste and barcodes. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from './api-schema'
import { readJson, writeJson } from './api'
import { invalidateKitchen } from './queries'
import { queryClient } from './query'
import type { Movement, Stock } from './types'
import { localizedRecord } from './format'

type Schemas = components['schemas']

export type Batch = Schemas['BatchOut']
export type Location = Schemas['LocationOut']
export type LocationKind = Schemas['LocationIn']['kind']
export type WasteStats = Schemas['WasteOut']
export type UsagePoint = Schemas['UsagePoint']
export type BarcodeHit = Schemas['BarcodeOut']
export type BatchPatch = Partial<Schemas['BatchPatch']>
export type BulkAction = Schemas['BulkIn']
export type StockStatus = Stock['status']
export type Reason = 'PHOTO_COOK' | 'RESTOCK_PHOTO' | 'RECEIPT' | 'MANUAL' | 'WASTE'

export const statusLabel: Record<StockStatus, string> = localizedRecord({
  ok: ['خوب', 'Good'],
  low: ['کم', 'Low'],
  expiring: ['نزدیک انقضا', 'Expiring soon'],
  expired: ['منقضی', 'Expired'],
})

export const kindLabel: Record<LocationKind, string> = localizedRecord({
  fridge: ['یخچال', 'Fridge'],
  freezer: ['فریزر', 'Freezer'],
  cabinet: ['کابینت', 'Cabinet'],
  custom: ['سفارشی', 'Custom'],
})

export type StockFilter = {
  status?: StockStatus
  location_id?: number
  category?: string
  q?: string
  sort?: 'name' | 'quantity' | 'expiry'
}

export type HistoryFilter = { reason?: Reason; ingredient_id?: number; since?: string }

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const pantryKeys = {
  stocks: (filter: StockFilter) => ['pantry', 'stocks', filter] as const,
  batches: (ingredientId?: number) => ['pantry', 'batches', ingredientId ?? 'all'] as const,
  locations: ['pantry', 'locations'] as const,
  history: (filter: HistoryFilter) => ['pantry', 'history', filter] as const,
  usage: (days: number) => ['pantry', 'usage', days] as const,
  waste: (days: number) => ['pantry', 'waste', days] as const,
  barcode: (code: string) => ['pantry', 'barcode', code] as const,
}

export const useFilteredStocks = (filter: StockFilter) =>
  useQuery({
    queryKey: pantryKeys.stocks(filter),
    queryFn: () => readJson<Stock[]>(`/api/pantry/stocks${query(filter)}`),
  })

export const useBatches = (ingredientId?: number) =>
  useQuery({
    queryKey: pantryKeys.batches(ingredientId),
    queryFn: () => readJson<Batch[]>(`/api/pantry/batches${query({ ingredient_id: ingredientId })}`),
  })

/** Start loading an item's batches as the finger lands on its row (see prefetchRecipe). */
export function prefetchBatches(ingredientId: number): void {
  void queryClient.prefetchQuery({
    queryKey: pantryKeys.batches(ingredientId),
    queryFn: () => readJson<Batch[]>(`/api/pantry/batches${query({ ingredient_id: ingredientId })}`),
    staleTime: 10_000,
  })
}

export const useLocations = () =>
  useQuery({ queryKey: pantryKeys.locations, queryFn: () => readJson<Location[]>('/api/pantry/locations') })

export const useHistory = (filter: HistoryFilter) =>
  useQuery({
    queryKey: pantryKeys.history(filter),
    queryFn: () => readJson<Movement[]>(`/api/pantry/transactions${query(filter)}`),
  })

export const useUsage = (days = 14) =>
  useQuery({ queryKey: pantryKeys.usage(days), queryFn: () => readJson<UsagePoint[]>(`/api/pantry/usage?days=${days}`) })

export const useWaste = (days = 30) =>
  useQuery({ queryKey: pantryKeys.waste(days), queryFn: () => readJson<WasteStats>(`/api/pantry/waste?days=${days}`) })

export const lookupBarcode = (code: string) =>
  readJson<BarcodeHit>(`/api/pantry/barcodes/${encodeURIComponent(code)}`)

/** Every Pantry Pro write; each one refreshes everything that reads stock. */
export function usePantryActions() {
  const client = useQueryClient()
  const onSettled = () => invalidateKitchen(client)

  const addLocation = useMutation({
    onSettled,
    mutationFn: (body: { name: string; kind: LocationKind }) => writeJson<Location>('/api/pantry/locations', body),
  })
  const renameLocation = useMutation({
    onSettled,
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      writeJson<Location>(`/api/pantry/locations/${id}`, { name }, 'PATCH'),
  })
  const removeLocation = useMutation({
    onSettled,
    mutationFn: ({ id, moveTo }: { id: number; moveTo?: number }) =>
      writeJson(`/api/pantry/locations/${id}${query({ move_to: moveTo })}`, {}, 'DELETE'),
  })
  const updateBatch = useMutation({
    onSettled,
    mutationFn: ({ id, patch }: { id: number; patch: BatchPatch }) =>
      writeJson<Batch>(`/api/pantry/batches/${id}`, { clear_expiry: false, ...patch }, 'PATCH'),
  })
  const discardBatch = useMutation({
    onSettled,
    mutationFn: ({ id, reason, note }: { id: number; reason: 'WASTE' | 'MANUAL'; note?: string }) =>
      writeJson<Stock[]>(`/api/pantry/batches/${id}/discard`, { reason, note: note || null }),
  })
  const bulk = useMutation({
    onSettled,
    mutationFn: (body: BulkAction) => writeJson<Stock[]>('/api/pantry/batches/bulk', body),
  })
  const adjust = useMutation({
    onSettled,
    mutationFn: ({
      ingredientId,
      quantity,
      minThreshold,
      note,
    }: {
      ingredientId: number
      quantity: string
      minThreshold?: string
      note?: string
    }) =>
      writeJson<Stock[]>(
        `/api/pantry/stocks/${ingredientId}`,
        { quantity, min_threshold: minThreshold ?? null, note: note || null },
        'PUT',
      ),
  })
  const restock = useMutation({
    onSettled,
    mutationFn: ({
      ingredientId,
      qty,
      expiresOn,
      locationId,
    }: {
      ingredientId: number
      qty: string
      expiresOn?: string
      locationId?: number
    }) =>
      writeJson<Stock[]>('/api/pantry/restocks', {
        reason: 'MANUAL',
        items: [{ ingredient_id: ingredientId, qty, expires_on: expiresOn || null, location_id: locationId ?? null }],
      }),
  })
  const linkBarcode = useMutation({
    onSettled,
    mutationFn: ({ code, ingredientId }: { code: string; ingredientId: number }) =>
      writeJson<BarcodeHit>('/api/pantry/barcodes', { code, ingredient_id: ingredientId }, 'PUT'),
  })

  return { addLocation, renameLocation, removeLocation, updateBatch, discardBatch, bulk, adjust, restock, linkBarcode }
}
