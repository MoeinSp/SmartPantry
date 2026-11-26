import { loadPrefs } from '../prefs'

/** Persian/Latin digits, but the numeral system follows the user's choice. */
export function toman(value: string | number): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return String(value)
  const digits = loadPrefs().digits === 'latn' ? 'latn' : 'arabext'
  return new Intl.NumberFormat('fa-IR', { numberingSystem: digits }).format(amount)
}

/** A price in the user's currency: stored amounts are toman, a rial is a tenth of one. */
export function money(value: string | number): string {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return String(value)
  return loadPrefs().currency === 'rial' ? `${toman(amount * 10)} ریال` : `${toman(amount)} تومان`
}

/** Latin digits in a ready-made string (a clock, a code) shown in the user's numeral system. */
export function localDigits(text: string): string {
  if (loadPrefs().digits === 'latn') return text
  return text.replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

export const difficultyLabel: Record<string, string> = {
  easy: 'آسان',
  medium: 'متوسط',
  hard: 'سخت',
}

export const categoryLabel: Record<string, string> = {
  produce: 'سبزی و صیفی',
  dairy: 'لبنیات',
  meat: 'گوشت',
  seafood: 'دریایی',
  grain: 'غلات',
  spice: 'ادویه',
  pantry: 'خشکبار و انبار',
  beverage: 'نوشیدنی',
  other: 'سایر',
}

export const unitLabel: Record<string, string> = {
  g: 'گرم',
  kg: 'کیلوگرم',
  ml: 'میلی‌لیتر',
  l: 'لیتر',
  pcs: 'عدد',
}

export const reasonLabel: Record<string, string> = {
  PHOTO_COOK: 'پخت',
  RESTOCK_PHOTO: 'عکس محصول',
  RECEIPT: 'رسید',
  MANUAL: 'دستی',
}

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
