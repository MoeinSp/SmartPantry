import { afterEach, describe, expect, it, vi } from 'vitest'
import { TOKEN_KEY } from './api'
import { forgetPrefsSync, syncPrefs } from './prefsSync'
import { defaultPrefs, loadPrefs, loadSyncState, savePrefs } from '../prefs'

function serve(...bodies: unknown[]) {
  const spy = vi.spyOn(globalThis, 'fetch')
  for (const body of bodies) {
    spy.mockResolvedValueOnce(
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )
  }
  return spy
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('prefs sync', () => {
  it('does nothing when signed out', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    await syncPrefs()
    expect(spy).not.toHaveBeenCalled()
  })

  it('adopts the server copy and ignores keys it does not know', async () => {
    localStorage.setItem(TOKEN_KEY, 'tok')
    serve({ prefs: { theme: 'dark', digits: 'latn', future: 1, scale: 3 }, version: 4, conflict: false })
    await syncPrefs()
    expect(loadPrefs()).toEqual({ ...defaultPrefs, theme: 'dark', digits: 'latn' })
    expect(loadSyncState().version).toBe(4)
  })

  it('sends local edits with the version it last saw, then clears them', async () => {
    localStorage.setItem(TOKEN_KEY, 'tok')
    serve({ prefs: {}, version: 2, conflict: false })
    await syncPrefs()
    savePrefs({ ...loadPrefs(), accent: 'basil' })
    expect(loadSyncState().pending).toEqual({ accent: 'basil' })

    const spy = serve({ prefs: { accent: 'basil', theme: 'dark' }, version: 3, conflict: true })
    await syncPrefs()
    const [, init] = spy.mock.calls.at(-1)!
    expect((init as RequestInit).method).toBe('PATCH')
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body.changes).toEqual({ accent: 'basil' })
    expect(body.base_version).toBe(2)
    expect(body.device).toMatch(/^d-/)
    expect(loadSyncState()).toEqual({ version: 3, pending: {} })
    expect(loadPrefs().theme).toBe('dark')
  })

  it('uploads settings made before sync when the server has none', async () => {
    localStorage.setItem('smartpantry.prefs', JSON.stringify({ ...defaultPrefs, density: 'compact' }))
    localStorage.setItem(TOKEN_KEY, 'tok')
    const spy = serve({ prefs: {}, version: 0, conflict: false }, { prefs: { density: 'compact' }, version: 1, conflict: false })
    await syncPrefs()
    const body = JSON.parse(String((spy.mock.calls[1][1] as RequestInit).body))
    expect(body.changes).toEqual({ density: 'compact' })
    expect(loadSyncState().version).toBe(1)
  })

  it('keeps edits queued when offline and forgets them on sign-out', async () => {
    localStorage.setItem(TOKEN_KEY, 'tok')
    savePrefs({ ...loadPrefs(), motion: 'reduce' })
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
    await expect(syncPrefs()).rejects.toThrow()
    expect(loadSyncState().pending).toEqual({ motion: 'reduce' })
    forgetPrefsSync()
    expect(loadSyncState()).toEqual({ version: 0, pending: {} })
  })
})
