import { describe, expect, it } from 'vitest'
import { MAX_EDGE, compressImage, targetSize } from './compressImage'

describe('targetSize', () => {
  it('keeps photos that already fit', () => {
    expect(targetSize(1600, 1200)).toEqual({ width: 1600, height: 1200 })
  })

  it('scales the long edge down to the limit and keeps the aspect ratio', () => {
    expect(targetSize(4000, 3000)).toEqual({ width: MAX_EDGE, height: 1536 })
    expect(targetSize(3000, 4000)).toEqual({ width: 1536, height: MAX_EDGE })
  })
})

describe('compressImage', () => {
  it('sends small files unchanged', async () => {
    const file = new File([new Uint8Array(1000)], 'label.jpg', { type: 'image/jpeg' })
    expect(await compressImage(file)).toBe(file)
  })

  it('falls back to the original when decoding is unavailable', async () => {
    const file = new File([new Uint8Array(500 * 1024)], 'label.heic', { type: 'image/heic' })
    expect(await compressImage(file)).toBe(file)
  })
})
