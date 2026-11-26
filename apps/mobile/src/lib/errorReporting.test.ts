import { describe, expect, it } from 'vitest'

import { scrubEvent, startErrorReporting } from './errorReporting'

describe('error reporting', () => {
  it('stays off without an https DSN', async () => {
    expect(await startErrorReporting(undefined)).toBe(false)
    expect(await startErrorReporting('')).toBe(false)
    expect(await startErrorReporting('http://key@sentry.example/1')).toBe(false)
  })

  it('strips credentials and bodies from events', () => {
    const event = scrubEvent({
      request: { headers: { Authorization: 'x', Cookie: 'c', Accept: 'json' }, data: { password: 'p' }, cookies: 's' },
    })
    expect(event.request?.headers).toEqual({ Authorization: '[removed]', Cookie: '[removed]', Accept: 'json' })
    expect(event.request?.data).toBeUndefined()
    expect(event.request?.cookies).toBeUndefined()
  })
})
