/*
 * The shared query cache. It is persisted to IndexedDB, so the app opens
 * offline with the last data it saw. Queries run "offline first": they try
 * once, and when the network is down they wait instead of failing.
 */
import { QueryClient } from '@tanstack/react-query'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { del, get, set } from 'idb-keyval'
import { SESSION_ERROR } from './api'

const WEEK = 1000 * 60 * 60 * 24 * 7

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: WEEK,
      networkMode: 'offlineFirst',
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      retry: (count, error) => !(error instanceof Error && error.message === SESSION_ERROR) && count < 2,
    },
    mutations: { networkMode: 'offlineFirst' },
  },
})

export const CACHE_KEY = 'smartpantry.cache'

export const persistOptions = {
  persister: createAsyncStoragePersister({
    key: CACHE_KEY,
    throttleTime: 1000,
    storage: {
      getItem: async (key: string) => (await get<string>(key)) ?? null,
      setItem: (key: string, value: string) => set(key, value),
      removeItem: (key: string) => del(key),
    },
  }),
  maxAge: WEEK,
  // Bump when a cached response shape changes, so old caches are dropped.
  buster: 'phase3-v1',
}

/** Forget everything cached (on logout or when another account signs in). */
export async function clearCache(): Promise<void> {
  queryClient.clear()
  await del(CACHE_KEY).catch(() => {})
}
