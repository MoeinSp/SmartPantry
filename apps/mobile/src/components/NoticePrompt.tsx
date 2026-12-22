import { useState } from 'react'
import { tr } from '../lib/i18n'
import { isNative } from '../lib/native'
import { askNoticePermission, useNoticePermission } from '../lib/notifications'
import { Button } from './ui'

const LATER_KEY = 'smartpantry.notices.later'

/** On home, once there is something to warn about: why reminders help, then Android's own question. */
export function NoticePrompt() {
  const allowed = useNoticePermission()
  const [later, setLater] = useState(() => localStorage.getItem(LATER_KEY) !== null)
  if (!isNative || allowed !== 'ask' || later) return null

  function dismiss() {
    localStorage.setItem(LATER_KEY, '1')
    setLater(true)
  }

  return (
    <section className="panel notice-prompt">
      <strong>{tr('پیش از خراب شدن خبرت کنیم؟', 'Want a heads-up before food goes off?')}</strong>
      <p>{tr('صبح روزی که چیزی به تاریخش نزدیک است یک اعلان می‌آید؛ بدون اینترنت هم کار می‌کند.', 'You get one notification on the morning something nears its date. It works offline too.')}</p>
      <div className="notice-prompt-actions">
        <Button tone="accent" onClick={() => void askNoticePermission()}>
          {tr('خبرم کن', 'Notify me')}
        </Button>
        <Button tone="plain" onClick={dismiss}>
          {tr('الان نه', 'Not now')}
        </Button>
      </div>
    </section>
  )
}

/** In settings: what stands between the switches and an actual notification, if anything. */
export function NoticeStatus() {
  const allowed = useNoticePermission()
  if (!isNative) {
    return <p className="notice-status">{tr('اعلان‌ها فقط در برنامهٔ اندروید می‌آیند، نه در نسخهٔ وب.', 'Notifications arrive in the Android app, not on the web.')}</p>
  }
  if (allowed === 'ask') {
    return (
      <div className="notice-status">
        <p>{tr('برای رسیدن اعلان‌ها، اندروید اجازه می‌خواهد.', 'Android needs your permission to show notifications.')}</p>
        <Button tone="accent" onClick={() => void askNoticePermission()}>
          {tr('اجازه بده', 'Allow')}
        </Button>
      </div>
    )
  }
  if (allowed === 'denied') {
    return (
      <p className="notice-status">
        {tr('اعلان‌های این برنامه در گوشی بسته است. از تنظیمات گوشی ← برنامه‌ها ← SmartPantry ← اعلان‌ها روشنش کن.', 'Notifications are off for this app. Turn them on in phone settings → Apps → SmartPantry → Notifications.')}
      </p>
    )
  }
  return null
}
