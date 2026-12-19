/*
 * The installed app's version. Updates come from the store (Myket / Bazaar),
 * so the app no longer downloads or installs APKs itself.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'

type AppInfoPlugin = {
  version(): Promise<{ versionCode: number; versionName: string }>
}

const AppInfo = registerPlugin<AppInfoPlugin>('AppInfo')

export const APP_VERSION_NAME = '1.6.0'

export async function installedVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) return APP_VERSION_NAME
  try {
    const info = await AppInfo.version()
    return info.versionName || APP_VERSION_NAME
  } catch {
    return APP_VERSION_NAME
  }
}
