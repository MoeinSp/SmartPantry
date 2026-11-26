/**
 * Shrinks a camera photo before upload. Phone photos are often 4-8 MB; the
 * vision service reads labels fine at 2048px on the long side, so we scale
 * down and re-encode as JPEG. Any failure (old WebView, odd format) falls back
 * to the original file: compression is an optimisation, never a blocker.
 * The server still re-encodes and strips EXIF, so this is not a security step.
 */
export const MAX_EDGE = 2048
const QUALITY = 0.82
/** Files already this small are sent as they are. */
const SKIP_BELOW = 400 * 1024

export function targetSize(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= maxEdge) return { width, height }
  const scale = maxEdge / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export async function compressImage(file: File): Promise<File> {
  if (file.size < SKIP_BELOW || !file.type.startsWith('image/')) return file
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file
  try {
    // imageOrientation applies EXIF rotation so the canvas draws the photo upright.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const { width, height } = targetSize(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      bitmap.close()
      return file
    }
    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
    if (!blob || blob.size >= file.size) return file
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg'
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified })
  } catch {
    return file
  }
}
