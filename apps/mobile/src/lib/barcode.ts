/*
 * Barcode scanning. On a phone the ML Kit scanner (Google code scanner on
 * Android, no camera permission needed) reads one code; on the web, or when
 * the scanner is missing, the caller falls back to typing the code.
 */
import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning'
import { isNative } from './native'

export type ScanOutcome = { kind: 'code'; code: string } | { kind: 'cancelled' } | { kind: 'unavailable'; reason: string }

const FORMATS = [
  BarcodeFormat.Ean13,
  BarcodeFormat.Ean8,
  BarcodeFormat.UpcA,
  BarcodeFormat.UpcE,
  BarcodeFormat.Code128,
  BarcodeFormat.QrCode,
]

/** Digits and letters only, the way the server stores a code. */
export function normalizeCode(raw: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹'
  const arabic = '٠١٢٣٤٥٦٧٨٩'
  return raw
    .trim()
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arabic.indexOf(d)))
    .replace(/[\s-]/g, '')
}

/** A code the server will accept: 4–64 letters or digits. */
export function isValidCode(code: string): boolean {
  return /^[0-9A-Za-z]{4,64}$/.test(code)
}

export async function scanBarcode(): Promise<ScanOutcome> {
  if (!isNative) return { kind: 'unavailable', reason: 'web' }
  try {
    const { supported } = await BarcodeScanner.isSupported()
    if (!supported) return { kind: 'unavailable', reason: 'unsupported' }
    const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()
    if (!available) {
      // Installs in the background; this scan falls back to typing.
      void BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {})
      return { kind: 'unavailable', reason: 'installing' }
    }
    const { barcodes } = await BarcodeScanner.scan({ formats: FORMATS })
    const raw = barcodes[0]?.rawValue
    return raw ? { kind: 'code', code: normalizeCode(raw) } : { kind: 'cancelled' }
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/cancel/i.test(message)) return { kind: 'cancelled' }
    return { kind: 'unavailable', reason: 'error' }
  }
}
