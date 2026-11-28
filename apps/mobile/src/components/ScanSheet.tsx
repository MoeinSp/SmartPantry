import { useState } from 'react'
import { IconScan } from '../lib/icons'
import { Button, FloatField, Status } from './ui'
import { BottomSheet } from './overlays'
import { useToast } from './toast'
import { fold } from './SearchSheet'
import { isValidCode, normalizeCode, scanBarcode } from '../lib/barcode'
import { lookupBarcode, usePantryActions } from '../lib/pantry'
import { useCatalogAll } from '../lib/queries'
import { isNative, tap } from '../lib/native'
import { tr } from '../lib/i18n'
import { localizedRecord } from '../lib/format'

type Step = { kind: 'code' } | { kind: 'looking' } | { kind: 'link'; code: string }

const unavailableText: Record<string, string> = localizedRecord({
  web: ['روی وب دوربین بارکدخوان نداریم؛ کد را تایپ کن.', 'No barcode camera on the web; type the code.'],
  unsupported: ['این دستگاه بارکدخوان ندارد؛ کد را تایپ کن.', "This device can't scan barcodes; type the code."],
  installing: [
    'بارکدخوان در حال نصب است؛ چند لحظهٔ دیگر دوباره امتحان کن یا کد را تایپ کن.',
    'The barcode scanner is installing; try again in a moment or type the code.',
  ],
  error: ['اسکن انجام نشد؛ کد را تایپ کن.', 'Scan failed; type the code.'],
})

/**
 * Scan (or type) a barcode. A known code opens its ingredient; an unknown one
 * asks which ingredient it is and remembers the link for next time.
 */
export function ScanSheet({ open, onClose, onFound }: { open: boolean; onClose: () => void; onFound: (ingredientId: number) => void }) {
  const [step, setStep] = useState<Step>({ kind: 'code' })
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const catalog = useCatalogAll()
  const actions = usePantryActions()
  const toast = useToast()

  async function resolve(raw: string) {
    const clean = normalizeCode(raw)
    if (!isValidCode(clean)) {
      setError(tr('کد بارکد باید ۴ تا ۶۴ حرف یا رقم باشد.', 'A barcode must be 4 to 64 letters or digits.'))
      return
    }
    setError('')
    setStep({ kind: 'looking' })
    try {
      const hit = await lookupBarcode(clean)
      if (hit.ingredient_id !== null) {
        tap('success')
        onClose()
        onFound(hit.ingredient_id)
      } else {
        setStep({ kind: 'link', code: clean })
      }
    } catch (failure) {
      setStep({ kind: 'code' })
      setError(failure instanceof Error ? failure.message : tr('بارکد را نتوانستیم بخوانیم', "Couldn't read the barcode"))
    }
  }

  async function scan() {
    setError('')
    const outcome = await scanBarcode()
    if (outcome.kind === 'code') {
      setCode(outcome.code)
      await resolve(outcome.code)
    } else if (outcome.kind === 'unavailable') {
      setError(unavailableText[outcome.reason] ?? unavailableText.error)
    }
  }

  async function link(ingredientId: number, codeToLink: string) {
    setError('')
    try {
      await actions.linkBarcode.mutateAsync({ code: codeToLink, ingredientId })
      tap('success')
      toast.show({ message: tr('بارکد ذخیره شد', 'Barcode saved'), tone: 'good' })
      onClose()
      onFound(ingredientId)
    } catch (failure) {
      tap('warn')
      setError(failure instanceof Error ? failure.message : tr('ثبت انجام نشد', 'Could not save'))
    }
  }

  const needle = fold(q.trim())
  const matches = (catalog.data ?? []).filter((item) => !needle || fold(item.name_fa).includes(needle)).slice(0, 30)

  return (
    <BottomSheet open={open} onClose={onClose} title={step.kind === 'link' ? tr('این بارکد چیست؟', 'What is this barcode?') : tr('اسکن بارکد', 'Scan barcode')}>
      {step.kind === 'link' ? (
        <div className="sheet-form">
          <p className="sub">
            {tr('بارکد', 'Barcode')} <bdi>{step.code}</bdi>{' '}
            {tr(
              'هنوز شناخته نشده. ماده‌اش را انتخاب کن تا دفعهٔ بعد خودکار پیدا شود.',
              "isn't known yet. Pick its ingredient so it's found automatically next time.",
            )}
          </p>
          <label className="field">
            <span>{tr('جستجو در کاتالوگ', 'Search the catalog')}</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('نام ماده', 'Ingredient name')} autoFocus />
          </label>
          <ul className="panel pick-list">
            {matches.map((item) => (
              <li key={item.ingredient_id}>
                <button type="button" className="pick-row" onClick={() => void link(item.ingredient_id, step.code)}>
                  {item.name_fa}
                </button>
              </li>
            ))}
          </ul>
          {error ? <Status>{error}</Status> : null}
          <Button tone="plain" block onClick={() => setStep({ kind: 'code' })}>
            {tr('بارکد دیگر', 'Another barcode')}
          </Button>
        </div>
      ) : (
        <form
          className="sheet-form"
          onSubmit={(event) => {
            event.preventDefault()
            void resolve(code)
          }}
        >
          {isNative ? (
            <Button tone="accent" block size="lg" onClick={() => void scan()} disabled={step.kind === 'looking'}>
              <IconScan size={18} />
              {tr('باز کردن دوربین', 'Open camera')}
            </Button>
          ) : null}
          <FloatField
            label={tr('کد بارکد', 'Barcode')}
            inputMode="numeric"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={64}
            autoFocus={!isNative}
          />
          {error ? <Status>{error}</Status> : null}
          <Button type="submit" tone={isNative ? 'plain' : 'accent'} block disabled={step.kind === 'looking' || !code.trim()}>
            {step.kind === 'looking' ? tr('در حال جستجو', 'Searching') : tr('پیدا کن', 'Find')}
          </Button>
        </form>
      )}
    </BottomSheet>
  )
}
