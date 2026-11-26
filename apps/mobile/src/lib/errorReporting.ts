import { APP_VERSION_NAME } from '../update'

/**
 * Sentry crash reporting, only when VITE_SENTRY_DSN is set at build time.
 * The SDK is loaded lazily so builds without a DSN don't ship it in the main chunk.
 * Auth headers and request bodies are stripped before anything leaves the device.
 */
export function scrubEvent<T extends { request?: { headers?: Record<string, string>; data?: unknown; cookies?: unknown } }>(
  event: T,
): T {
  const request = event.request
  if (request) {
    if (request.headers) {
      for (const name of Object.keys(request.headers)) {
        if (['authorization', 'cookie'].includes(name.toLowerCase())) request.headers[name] = '[removed]'
      }
    }
    delete request.data
    delete request.cookies
  }
  return event
}

export async function startErrorReporting(dsn: unknown = import.meta.env.VITE_SENTRY_DSN): Promise<boolean> {
  if (typeof dsn !== 'string' || !dsn.startsWith('https://')) return false
  try {
    const Sentry = await import('@sentry/capacitor')
    Sentry.init({
      dsn,
      release: `smartpantry-mobile@${APP_VERSION_NAME}`,
      environment: import.meta.env.MODE,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeSend: (event) => scrubEvent(event as never),
    })
    return true
  } catch {
    return false
  }
}
