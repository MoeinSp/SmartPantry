import { describe, expect, it } from 'vitest'

import { normalizePhone } from './GateView'

describe('normalizePhone', () => {
  it.each(['09121234567', '۰۹۱۲۱۲۳۴۵۶۷', '+989121234567', '00989121234567', '989121234567', '9121234567', '0912 123 4567'])(
    'reads %s as 09121234567',
    (raw) => {
      expect(normalizePhone(raw)).toBe('09121234567')
    },
  )

  it.each(['', '0212345678', '091212345', 'abc', '+18005551234'])('refuses %s', (raw) => {
    expect(normalizePhone(raw)).toBeNull()
  })
})
