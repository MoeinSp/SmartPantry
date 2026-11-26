import { loadPrefs } from '../prefs'
import { isEnglish, tr } from './i18n'

/** Persian/Latin digits, but the numeral system follows the user's choice. */
export function toman(value: string | number): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return String(value)
  if (isEnglish()) return new Intl.NumberFormat('en-US', { numberingSystem: 'latn' }).format(amount)
  const digits = loadPrefs().digits === 'latn' ? 'latn' : 'arabext'
  return new Intl.NumberFormat('fa-IR', { numberingSystem: digits }).format(amount)
}

/** A price in the user's currency: stored amounts are toman, a rial is a tenth of one. */
export function money(value: string | number): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return String(value)
  return loadPrefs().currency === 'rial'
    ? `${toman(amount * 10)} ${tr('ریال', 'rial')}`
    : `${toman(amount)} ${tr('تومان', 'toman')}`
}

/** Latin digits in a ready-made string (a clock, a code) shown in the user's numeral system. */
export function localDigits(text: string): string {
  if (isEnglish() || loadPrefs().digits === 'latn') return text
  return text.replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

/**
 * A label record that answers in the current language at access time. Keys
 * stay enumerable, so Object.keys/entries and `record[key]` keep working.
 */
export function localizedRecord<K extends string>(pairs: Record<K, readonly [string, string]>): Record<K, string> {
  const record = {} as Record<K, string>
  for (const [key, [fa, en]] of Object.entries(pairs) as [K, readonly [string, string]][]) {
    Object.defineProperty(record, key, { enumerable: true, get: () => tr(fa, en) })
  }
  return record
}

/** Like localizedRecord, for a fixed list indexed by position (weekday names). */
export function localizedList(pairs: readonly (readonly [string, string])[]): string[] {
  const list: string[] = new Array<string>(pairs.length)
  pairs.forEach(([fa, en], index) => {
    Object.defineProperty(list, index, { enumerable: true, get: () => tr(fa, en) })
  })
  return list
}

export const difficultyLabel: Record<string, string> = localizedRecord({
  easy: ['آسان', 'Easy'],
  medium: ['متوسط', 'Medium'],
  hard: ['سخت', 'Hard'],
})

export const categoryLabel: Record<string, string> = localizedRecord({
  produce: ['سبزی و صیفی', 'Produce'],
  dairy: ['لبنیات', 'Dairy'],
  meat: ['گوشت', 'Meat'],
  seafood: ['دریایی', 'Seafood'],
  grain: ['غلات', 'Grains'],
  spice: ['ادویه', 'Spices'],
  pantry: ['خشکبار و انبار', 'Dry goods'],
  beverage: ['نوشیدنی', 'Beverages'],
  other: ['سایر', 'Other'],
})

export const unitLabel: Record<string, string> = localizedRecord({
  g: ['گرم', 'g'],
  kg: ['کیلوگرم', 'kg'],
  ml: ['میلی‌لیتر', 'ml'],
  l: ['لیتر', 'L'],
  pcs: ['عدد', 'pcs'],
})

export const reasonLabel: Record<string, string> = localizedRecord({
  PHOTO_COOK: ['پخت', 'Cooked'],
  RESTOCK_PHOTO: ['عکس محصول', 'Product photo'],
  RECEIPT: ['رسید', 'Receipt'],
  MANUAL: ['دستی', 'Manual'],
})

/** A colour used by the little food blocks inside the fridge illustration. */
const categoryTint: Record<string, string> = {
  produce: '#6fa551',
  dairy: '#e8dfc6',
  meat: '#bb5a51',
  seafood: '#5f8fa8',
  grain: '#c9a55f',
  spice: '#c4763a',
  pantry: '#a98359',
  beverage: '#7fa9a0',
  other: '#9d8f7d',
}

export function tintFor(category: string): string {
  return categoryTint[category] ?? categoryTint.other
}

/** Colour guess from the ingredient name, for the fridge cutaway. */
export function tintForName(name: string, unit: string): string {
  if (unit === 'ml' || unit === 'l') return categoryTint.beverage
  if (/شیر|ماست|پنیر|کره|دوغ|خامه/.test(name)) return categoryTint.dairy
  if (/مرغ|گوشت|ماهی|میگو|تخم/.test(name)) return categoryTint.meat
  if (/برنج|آرد|نان|ماکارونی|جو|بلغور/.test(name)) return categoryTint.grain
  if (/زردچوبه|فلفل|دارچین|زعفران|نمک|زیره/.test(name)) return categoryTint.spice
  if (/عسل|مربا|رب|کنسرو|زیتون|روغن|سرکه/.test(name)) return categoryTint.pantry
  return categoryTint.produce
}

/** Which silhouette the food block should take. */
export function shapeFor(name: string, unit: string): 'block' | 'round' | 'bottle' | 'jar' {
  if (unit === 'ml' || unit === 'l') return 'bottle'
  if (/تخم|لیمو|سیب|پرتقال|گوجه|پیاز|سیر/.test(name)) return 'round'
  if (/عسل|مربا|رب|کنسرو|زیتون/.test(name)) return 'jar'
  return 'block'
}

export function relativeFreshness(quantity: string, threshold: string): number {
  const qty = Number(quantity)
  const min = Number(threshold)
  if (!Number.isFinite(qty) || qty <= 0) return 0
  const span = Math.max(min * 2.2, qty, 1)
  return clamp01(qty / span)
}

/** Two letters for an avatar: first letters of the first and last word. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2)
  return `${parts[0][0]}‌${parts[parts.length - 1][0]}`
}
