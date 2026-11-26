/*
 * Tiny two-language helper. Every UI string is written as a pair right where
 * it is used — tr('ورود', 'Sign in') — so a screen can never ship with one
 * language missing, and no key catalogue has to be kept in sync.
 *
 * The current language is set by applyPrefs(); App remounts the shell when it
 * changes, so plain calls during render always see the new value.
 */

export type Lang = 'fa' | 'en'

let current: Lang = typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'fa'

export function setLanguage(next: Lang): void {
  current = next
}

export function lang(): Lang {
  return current
}

export function isEnglish(): boolean {
  return current === 'en'
}

/** Pick the Persian or English text for the current language. */
export function tr(fa: string, en: string): string {
  return current === 'en' ? en : fa
}

/** Locale tag for Intl formatters (numbers, dates). */
export function locale(): string {
  return current === 'en' ? 'en-US' : 'fa-IR'
}
