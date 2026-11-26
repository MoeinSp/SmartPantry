import { describe, expect, it } from 'vitest'

import { releaseFile } from './update'

describe('release channel', () => {
  it('uses the beta manifest only for the beta channel', () => {
    expect(releaseFile('beta')).toBe('app-release-beta.json')
    expect(releaseFile('stable')).toBe('app-release.json')
    expect(releaseFile(undefined)).toBe('app-release.json')
    expect(releaseFile('nightly')).toBe('app-release.json')
  })
})
