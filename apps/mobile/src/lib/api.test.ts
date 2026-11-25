import { describe, expect, it, vi } from 'vitest'
import { dropSession, errorText, readJson, TOKEN_KEY, writeJson } from './api'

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
