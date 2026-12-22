/*
 * Hands the planned notices to Android. Nothing here talks to a server: the phone
 * keeps the alarms itself, so they ring with the app closed and offline.
 * The plugin is loaded on demand; on the web all of this does nothing.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { usePrefs } from '../prefs'
import { tr } from './i18n'
import { isNative } from './native'
import { planNotices, shoppingMemory, type PlannedNotice, type ShoppingMemory } from './notifyPlan'
import { useStocks } from './queries'

// The module, never the plugin itself: a plugin proxy looks like a promise to `await`.
const plugin = () => import('@capacitor/local-notifications')

const CHANNEL = 'reminders'
const MEMORY_KEY = 'smartpantry.notices.shopping'

export type NoticePermission = 'unknown' | 'granted' | 'ask' | 'denied'

let permission: NoticePermission = 'unknown'
const listeners = new Set<() => void>()

function setPermission(display: string) {
  const next: NoticePermission = display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'ask'
  if (next === permission) return
  permission = next
  listeners.forEach((listener) => listener())
}

async function readPermission(): Promise<void> {
  if (!isNative) return
  try {
    const { LocalNotifications } = await plugin()
    setPermission((await LocalNotifications.checkPermissions()).display)
  } catch {
    // An old WebView or a missing plugin: stays unknown and nothing is offered.
  }
}

/** Ask Android for permission. Only ever called from a button the user pressed. */
export async function askNoticePermission(): Promise<boolean> {
  try {
    const { LocalNotifications } = await plugin()
    setPermission((await LocalNotifications.requestPermissions()).display)
  } catch {
    return false
  }
  return permission === 'granted'
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // The user may come back from the phone's settings with another answer.
  const onShow = () => {
    if (document.visibilityState === 'visible') void readPermission()
  }
  document.addEventListener('visibilitychange', onShow)
  void readPermission()
  return () => {
    listeners.delete(listener)
    document.removeEventListener('visibilitychange', onShow)
  }
}

export function useNoticePermission(): NoticePermission {
  return useSyncExternalStore(subscribe, () => permission)
}

function readMemory(): ShoppingMemory | null {
  try {
    const saved = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? 'null') as ShoppingMemory | null
    return saved && Array.isArray(saved.names) && Number.isFinite(saved.at) ? saved : null
  } catch {
    return null
  }
}

// One change at a time: a sign-out must not lose a race with a plan still being written.
let queue: Promise<void> = Promise.resolve()

function inTurn(run: () => Promise<void>): Promise<void> {
  queue = queue.then(run).catch(() => {})
  return queue
}

/** Replace everything still waiting with this list. Notices already on screen stay. */
function replaceNotices(notices: PlannedNotice[]): Promise<void> {
  return inTurn(async () => {
    const { LocalNotifications } = await plugin()
    const waiting = (await LocalNotifications.getPending()).notifications.map(({ id }) => ({ id }))
    if (waiting.length) await LocalNotifications.cancel({ notifications: waiting })
    if (!notices.length) return
    await LocalNotifications.createChannel({
      id: CHANNEL,
      name: tr('یادآورهای آشپزخانه', 'Kitchen reminders'),
      importance: 3,
    })
    await LocalNotifications.schedule({
      notifications: notices.map((notice) => ({
        id: notice.id,
        title: notice.title,
        body: notice.body,
        largeBody: notice.body,
        channelId: CHANNEL,
        // A few minutes either way is fine, so no exact-alarm permission is needed.
        isExactNotification: false,
        schedule: { at: notice.at, allowWhileIdle: true },
        extra: { path: notice.path },
      })),
    })
  })
}

/** Signed out: the next person on this phone must not see this kitchen's reminders. */
export function clearNotices(): void {
  localStorage.removeItem(MEMORY_KEY)
  if (isNative) void replaceNotices([])
}

/** Keeps the phone's reminders in step with the pantry and the settings. Draws nothing. */
export function NoticeSync({ onOpen }: { onOpen: (path: string) => void }) {
  const prefs = usePrefs()
  const stocks = useStocks().data
  const allowed = useNoticePermission()

  useEffect(() => {
    if (!stocks || allowed === 'unknown') return
    if (allowed !== 'granted') {
      void replaceNotices([])
      return
    }
    const low = stocks.filter((stock) => Number(stock.quantity) <= Number(stock.min_threshold)).map((stock) => stock.name_fa)
    const shopping = prefs.notifyShopping ? shoppingMemory(low, readMemory(), prefs) : null
    if (shopping) localStorage.setItem(MEMORY_KEY, JSON.stringify(shopping))
    else localStorage.removeItem(MEMORY_KEY)
    const expiring = stocks
      .filter((stock) => Number(stock.quantity) > 0)
      .map((stock) => ({ name: stock.name_fa, expires_on: stock.expires_on }))
    void replaceNotices(planNotices(prefs, { expiring, shopping }))
  }, [stocks, prefs, allowed])

  useEffect(() => {
    let gone = false
    let stop = () => {}
    void plugin()
      .then(({ LocalNotifications }) =>
        LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
          const path = (notification.extra as { path?: unknown } | undefined)?.path
          if (typeof path === 'string' && path.startsWith('/')) onOpen(path)
        }),
      )
      .then((handle) => {
        stop = () => void handle.remove()
        if (gone) stop()
      })
      .catch(() => {})
    return () => {
      gone = true
      stop()
    }
  }, [onOpen])

  return null
}
