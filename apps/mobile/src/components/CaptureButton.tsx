import { useState, type ReactNode } from 'react'
import { inspectPhoto } from '../lib/api'
import type { Purpose, View } from '../lib/types'
import { Status } from './ui'
import { tr } from '../lib/i18n'

/**
 * لیبلِ عکس‌برداری: فایل را می‌فرستد، بینایی می‌خواند و
 * بعد به صفحهٔ تأیید می‌برد. همه‌جا از همین استفاده می‌شود.
 */
export function CaptureButton({
  purpose,
  className,
  children,
  onOpen,
}: {
  purpose: Purpose
  className: string
  children: ReactNode
  onOpen: (view: View) => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function pick(file: File) {
    setFailed(false)
    setBusy(true)
    try {
      const captured = await inspectPhoto(file, purpose)
      onOpen({
        name: 'confirm',
        purpose,
        photoId: captured.photoId,
        drafts: captured.drafts,
        note: captured.note,
      })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <label className={`${className}${busy ? ' busy' : ''}`} aria-busy={busy}>
        {children}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void pick(file)
            event.target.value = ''
          }}
        />
      </label>
      {failed ? <Status>{tr('عکس خوانده نشد. یک بار دیگر امتحان کن.', 'Could not read the photo. Try again.')}</Status> : null}
    </>
  )
}