import { Capacitor, registerPlugin } from '@capacitor/core'
import { tr } from './lib/i18n'

export type Release = {
  versionCode: number
  versionName: string
  apkUrl: string
  notes: string
}

type UpdateInstallerPlugin = {
  version(): Promise<{ versionCode: number; versionName: string }>
  install(options: { url: string }): Promise<void>
}

const UpdateInstaller = registerPlugin<UpdateInstallerPlugin>('UpdateInstaller')

export const APP_VERSION_NAME = '1.4.4'

export async function installedVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) return APP_VERSION_NAME
  try {
    const info = await UpdateInstaller.version()
    return info.versionName || APP_VERSION_NAME
  } catch {
    return APP_VERSION_NAME
  }
}

const RELEASE_HOST = 'https://test1.spayerx.ir'

export function releaseFile(channel: unknown): string {
  return channel === 'beta' ? 'app-release-beta.json' : 'app-release.json'
}

function releaseUrl(): string {
  const base = String(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
  return `${base || RELEASE_HOST}/${releaseFile(import.meta.env.VITE_RELEASE_CHANNEL)}`
}

/**
 * Ask the server for a newer release. Resolves null when this build is the
 * newest and throws when the check itself failed (offline, bad manifest), so a
 * manual check can say so instead of claiming the app is up to date.
 */
export async function checkForUpdate(): Promise<Release | null> {
  if (!Capacitor.isNativePlatform()) return null
  const local = await UpdateInstaller.version()
  // A unique query string defeats any cache between the phone and the server.
  const response = await fetch(`${releaseUrl()}?t=${Date.now()}`, { cache: 'no-store' })
  if (!response.ok) throw new Error(`release manifest ${response.status}`)
  const remote = (await response.json()) as Partial<Release>
  if (typeof remote.versionCode !== 'number') throw new Error('release manifest has no versionCode')
  if (remote.versionCode <= Number(local.versionCode)) return null
  if (typeof remote.apkUrl !== 'string' || !remote.apkUrl.startsWith('https://')) {
    throw new Error('release manifest has no https apkUrl')
  }
  return {
    versionCode: remote.versionCode,
    versionName: remote.versionName ?? String(remote.versionCode),
    apkUrl: remote.apkUrl,
    notes: remote.notes ?? tr('نسخهٔ تازه‌ای از برنامه آماده است.', 'A new version of the app is ready.'),
  }
}

/** Background check: never throws; null when nothing is newer or the check failed. */
export async function lookForUpdate(): Promise<Release | null> {
  try {
    return await checkForUpdate()
  } catch {
    return null
  }
}

export async function installRelease(url: string): Promise<void> {
  await UpdateInstaller.install({ url })
}
