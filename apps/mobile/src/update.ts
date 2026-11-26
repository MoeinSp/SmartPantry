import { Capacitor, registerPlugin } from '@capacitor/core'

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

export const APP_VERSION_NAME = '1.3'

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

export async function lookForUpdate(): Promise<Release | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    const local = await UpdateInstaller.version()
    const response = await fetch(releaseUrl(), { cache: 'no-store' })
    if (!response.ok) return null
    const remote = (await response.json()) as Partial<Release>
    if (typeof remote.versionCode !== 'number' || remote.versionCode <= Number(local.versionCode)) return null
    if (typeof remote.apkUrl !== 'string' || !remote.apkUrl.startsWith('https://')) return null
    return {
      versionCode: remote.versionCode,
      versionName: remote.versionName ?? String(remote.versionCode),
      apkUrl: remote.apkUrl,
      notes: remote.notes ?? 'نسخهٔ تازه‌ای از برنامه آماده است.',
    }
  } catch {
    return null
  }
}

export async function installRelease(url: string): Promise<void> {
  await UpdateInstaller.install({ url })
}
