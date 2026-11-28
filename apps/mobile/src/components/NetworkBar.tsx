/*
 * Network status strip. Shows when the device is offline or when queued
 * writes are waiting, and sends the queue as soon as the network is back.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { flush, useOutbox } from '../lib/outbox'
import { invalidateKitchen } from '../lib/queries'
import { toman } from '../lib/format'
import { IconRefresh } from '../lib/icons'
import { tap } from '../lib/native'
import { useToast } from './toast'
import { tr } from '../lib/i18n'

function subscribe(listener: () => void) {
  return onlineManager.subscribe(() => listener())
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => onlineManager.isOnline(), () => true)
}

export function NetworkBar() {
  const online = useOnline()
  const { pending, syncing } = useOutbox()
  const client = useQueryClient()
  const toast = useToast()
  const waiting = pending.length

  useEffect(() => {
    if (!online || waiting === 0) return
    let active = true
    void flush().then((result) => {
      if (!active) return
      if (result.sent > 0) {
        void invalidateKitchen(client)
        tap('success')
        toast.show({ message: tr(
            `${toman(String(result.sent))} کار آفلاین ثبت شد.`,
            `${toman(String(result.sent))} offline ${result.sent === 1 ? 'change' : 'changes'} saved.`,
          ), tone: 'good' })
      }
      result.dropped.forEach((item) => {
        toast.show({ message: tr(`«${item.label}» ثبت نشد؛ سرور آن را نپذیرفت.`, `"${item.label}" was not saved; the server rejected it.`), tone: 'warn', duration: 6000 })
      })
    })
    return () => {
      active = false
    }
    // The queue length changes as items are sent; run again only when it grows or the network returns.
  }, [online, waiting > 0]) // eslint-disable-line react-hooks/exhaustive-deps

  if (online && waiting === 0) return null

  return (
    <div className="netbar" role="status" data-state={online ? 'sync' : 'off'}>
      {online ? (
        <>
          <IconRefresh size={13} className={syncing ? 'spin' : undefined} />
          {tr(`در حال ارسال ${toman(String(waiting))} کار ذخیره‌شده`, `Sending ${toman(String(waiting))} saved ${waiting === 1 ? 'change' : 'changes'}`)}
        </>
      ) : (
        <>
          <span className="netbar-dot" aria-hidden="true" />
          {waiting > 0
            ? tr(`آفلاینی · ${toman(String(waiting))} کار در صف`, `Offline · ${toman(String(waiting))} queued`)
            : tr('آفلاینی · آخرین دادهٔ ذخیره‌شده را می‌بینی', 'Offline · showing the last saved data')}
        </>
      )}
    </div>
  )
}
