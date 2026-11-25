/*
 * Capacitor bridge: Android back button, deep links, status bar, splash
 * screen, keyboard, haptics and share. On the web each piece falls back to
 * the browser (or does nothing), so the same code runs in both places.
 */
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { App as NativeApp } from '@capacitor/app'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Keyboard } from '@capacitor/keyboard'
import { Network } from '@capacitor/network'
import { Share } from '@capacitor/share'
import { SplashScreen } from '@capacitor/splash-screen'
import { StatusBar, Style } from '@capacitor/status-bar'
import { focusManager, onlineManager } from '@tanstack/react-query'

export const isNative = Capacitor.isNativePlatform()

function release(handles: Promise<PluginListenerHandle>[]) {
  handles.forEach((handle) => {
    void handle.then((h) => h.remove()).catch(() => {})
  })
}

/** Light tap for navigation, a pattern for success or a warning. */
export function tap(kind: 'light' | 'success' | 'warn' = 'light'): void {
  if (!isNative) {
    navigator.vibrate?.(kind === 'light' ? 8 : 18)
    return
  }
  const run =
    kind === 'light'
      ? Haptics.impact({ style: ImpactStyle.Light })
      : Haptics.notification({ type: kind === 'success' ? NotificationType.Success : NotificationType.Warning })
  void run.catch(() => {})
}

/** Share text through the system sheet; on the web, copy it when sharing is missing. */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (isNative) {
      await Share.share({ title, text, dialogTitle: title })
      return 'shared'
    }
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text })
      return 'shared'
    }
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}

/** Tell the query cache when the app is in front and when the network is up. */
export function wireQueries(): void {
  if (!isNative) return
  focusManager.setEventListener((setFocused) => {
    const handle = NativeApp.addListener('appStateChange', ({ isActive }) => setFocused(isActive))
    return () => release([handle])
  })
  onlineManager.setEventListener((setOnline) => {
    const handle = Network.addListener('networkStatusChange', (status) => setOnline(status.connected))
    void Network.getStatus()
      .then((status) => setOnline(status.connected))
      .catch(() => {})
    return () => release([handle])
  })
}

/** Keep the status bar matching the light or dark theme. */
export function watchStatusBar(): void {
  if (!isNative) return
  const root = document.documentElement
  const sync = () => {
    const dark = root.dataset.theme === 'dark'
    const paper = getComputedStyle(root).getPropertyValue('--paper').trim()
    void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
    if (paper) void StatusBar.setBackgroundColor({ color: paper }).catch(() => {})
  }
  sync()
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'] })
}

export function hideSplash(): void {
  if (isNative) void SplashScreen.hide({ fadeOutDuration: 220 }).catch(() => {})
}

/**
 * Android back button, deep links and the keyboard. `onBack` returns false
 * when there is nowhere to go back to; the app then closes.
 */
export function setupNative(handlers: { onBack: () => boolean; onUrl: (url: string) => void }): () => void {
  if (!isNative) return () => {}
  const root = document.documentElement
  const handles = [
    NativeApp.addListener('backButton', () => {
      if (!handlers.onBack()) void NativeApp.exitApp()
    }),
    NativeApp.addListener('appUrlOpen', (event) => handlers.onUrl(event.url)),
    Keyboard.addListener('keyboardWillShow', () => root.classList.add('keyboard-open')),
    Keyboard.addListener('keyboardWillHide', () => root.classList.remove('keyboard-open')),
  ]
  void NativeApp.getLaunchUrl()
    .then((launch) => {
      if (launch?.url) handlers.onUrl(launch.url)
    })
    .catch(() => {})
  return () => release(handles)
}
