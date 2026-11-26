import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dropSession, endSession, errorText, readJson, REFRESH_KEY, saveSession, SESSION_ERROR, TOKEN_KEY, writeJson } from './api'

function reply(status: number, body: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  )
}

describe('api', () => {
  it('sends the bearer token', async () => {
    localStorage.setItem(TOKEN_KEY, 'tok')
    const fetchMock = reply(200, [])
    await readJson('/api/pantry/stocks')
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' })
  })

  it('drops the session on 401', async () => {
    localStorage.setItem(TOKEN_KEY, 'tok')
    const onDrop = vi.fn()
    window.addEventListener('smartpantry-session', onDrop)
    reply(401, { detail: 'وارد حساب شو', code: 'unauthorized' })
    await expect(readJson('/api/pantry/stocks')).rejects.toThrow('وارد حساب شو')
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(onDrop).toHaveBeenCalledOnce()
    window.removeEventListener('smartpantry-session', onDrop)
  })

  it('surfaces the server detail from the unified error body', async () => {
    reply(409, { detail: 'این ایمیل قبلاً ثبت شده', code: 'conflict', request_id: 'r1' })
    await expect(writeJson('/api/identity/register', {})).rejects.toThrow('این ایمیل قبلاً ثبت شده')
  })

  it('falls back when detail is a validation list', () => {
    expect(errorText({ detail: [{ loc: ['body'], msg: 'x', type: 'missing' }] }, 'پیشفرض')).toBe('پیشفرض')
  })

  it('dropSession clears the token', () => {
    localStorage.setItem(TOKEN_KEY, 'tok')
    dropSession()
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  })
})

describe('refresh tokens', () => {
  beforeEach(() => {
    // Earlier tests leave their fetch spy behind; its calls would skew the indexes below.
    vi.restoreAllMocks()
    localStorage.clear()
  })

  function json(status: number, body: unknown) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }

  it('refreshes once on 401 and retries with the new token', async () => {
    saveSession('old', 'r1')
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(401, { detail: 'expired' }))
      .mockResolvedValueOnce(json(200, { access_token: 'new', refresh_token: 'r2' }))
      .mockResolvedValueOnce(json(200, [1]))
    await expect(readJson('/api/pantry/stocks')).resolves.toEqual([1])
    expect(String(fetchMock.mock.calls[1][0])).toContain('/api/identity/refresh')
    const sent = (fetchMock.mock.calls[2][1] as RequestInit).headers as Record<string, string>
    expect(sent).toEqual({ Authorization: ['Bearer', 'new'].join(' ') })
    expect(localStorage.getItem(REFRESH_KEY)).toBe('r2')
    fetchMock.mockRestore()
  })

  it('parallel 401s share one refresh, so rotation never looks like reuse', async () => {
    saveSession('old', 'r1')
    let refreshes = 0
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/refresh')) {
        refreshes += 1
        return json(200, { access_token: 'new', refresh_token: 'r2' })
      }
      const auth = (init?.headers as Record<string, string>)?.Authorization
      return auth === ['Bearer', 'new'].join(' ') ? json(200, []) : json(401, {})
    })
    await Promise.all([readJson('/a'), readJson('/b'), readJson('/c')])
    expect(refreshes).toBe(1)
    fetchMock.mockRestore()
  })

  it('a refused refresh drops the session', async () => {
    saveSession('old', 'r1')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(401, {}))
    await expect(readJson('/api/pantry/stocks')).rejects.toThrow(SESSION_ERROR)
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
    fetchMock.mockRestore()
  })

  it('endSession revokes the refresh token on the server', async () => {
    saveSession('a', 'r9')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(200, { ok: true }))
    await endSession()
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/identity/logout')
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ refresh_token: 'r9' })
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
    fetchMock.mockRestore()
  })
})
