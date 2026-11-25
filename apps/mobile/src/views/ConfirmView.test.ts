import { describe, expect, it } from 'vitest'
import { confidenceOf } from './ConfirmView'
import type { Draft } from '../lib/types'

const base: Draft = { key: 'a', ingredient_id: 1, name_fa: 'شیر', unit: 'ml', qty: '1', raw_label: 'شیر' }

describe('confidenceOf', () => {
  it('shows nothing for a line the user typed', () => {
    expect(confidenceOf(base)).toBeNull()
    expect(confidenceOf({ ...base, confidence: Number.NaN })).toBeNull()
  })

  it('grades sure, check and unsure lines', () => {
    expect(confidenceOf({ ...base, confidence: 0.95 })?.tone).toBe('good')
    expect(confidenceOf({ ...base, confidence: 0.6 })?.tone).toBe('warn')
    expect(confidenceOf({ ...base, confidence: 0.2 })?.tone).toBe('bad')
  })
})
