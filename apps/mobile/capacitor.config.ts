import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.smartpantry.app',
  appName: 'SmartPantry',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_pantry', iconColor: '#D9449C' },
  },
  server: {
    androidScheme: 'https',
  },
}

export default config
