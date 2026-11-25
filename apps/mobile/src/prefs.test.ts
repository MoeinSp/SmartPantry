import { describe, expect, it } from 'vitest'
import { applyPrefs, defaultPrefs, loadPrefs, savePrefs } from './prefs'

describe('prefs', () => {
  it('returns defaults when nothing is stored or storage is corrupt', () => {
    expect(loadPrefs()).toEqual(defaultPrefs)
    localStorage.setItem('smartpantry.prefs', '{not json')
    expect(loadPrefs()).toEqual(defaultPrefs)
  })

  it('merges stored values over defaults', () => {
    localStorage.setItem('smartpantry.prefs', JSON.stringify({ accent: 'basil' }))
    expect(loadPrefs()).toEqual({ ...defaultPrefs, accent: 'basil' })
  })

  it('save persists and applies to the document', () => {
    savePrefs({ ...defaultPrefs, theme: 'dark', density: 'compact' })
    expect(loadPrefs().theme).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.density).toBe('compact')
  })

  it('applyPrefs sets every data attribute', () => {
    applyPrefs({ ...defaultPrefs, accent: 'plum', scale: 'large', motion: 'reduce' })
    const ds = document.documentElement.dataset
    expect([ds.accent, ds.scale, ds.motion]).toEqual(['plum', 'large', 'reduce'])
  })
})
