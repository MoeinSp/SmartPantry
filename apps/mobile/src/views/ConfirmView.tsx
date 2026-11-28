import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { writeJson } from '../lib/api'
import { sendOrQueue } from '../lib/outbox'
import { invalidateKitchen, useCatalogAll } from '../lib/queries'
import { toman, unitLabel } from '../lib/format'
import { IconCheck, IconPlus, IconSparkle } from '../lib/icons'
import { tap } from '../lib/native'
import type { Draft, Ingredient, Purpose, View } from '../lib/types'
import { Status, Button, EmptyCard } from '../components/ui'
import { useToast } from '../components/toast'
import { tr } from '../lib/i18n'

type Props = {
  purpose: Purpose
  photoId: number
  initialDrafts: Draft[]
  note: string
  onOpen: (view: View) => void
}

function complete(draft: Draft): boolean {
  return draft.ingredient_id !== null && Number(draft.qty) > 0
}

/** How sure the reader was, as a label and a tone for the badge. */
export function confidenceOf(draft: Draft): { label: string; tone: 'good' | 'warn' | 'bad' } | null {
  if (draft.confidence === undefined || Number.isNaN(draft.confidence)) return null
  if (draft.confidence >= 0.9) return { label: tr('مطمئن', 'Confident'), tone: 'good' }
  if (draft.confidence >= 0.5) return { label: tr('بررسی کن', 'Check'), tone: 'warn' }
  return { label: tr('نامطمئن', 'Unsure'), tone: 'bad' }
}

const copy = (): Record<Purpose, { title: string; action: string; done: View; sent: string }> => ({
  product: { title: tr('عکس محصول', 'Product photo'), action: tr('به یخچال اضافه کن', 'Add to pantry'), done: { name: 'pantry' }, sent: tr('به یخچال اضافه شد.', 'Added to the pantry.') },
  receipt: { title: tr('خریدهای رسید', 'Receipt items'), action: tr('به یخچال اضافه کن', 'Add to pantry'), done: { name: 'pantry' }, sent: tr('خریدها به یخچال رفت.', 'Purchases added to the pantry.') },
  cook: { title: tr('مواد پخت', 'Cooking ingredients'), action: tr('از موجودی کم کن', 'Deduct from stock'), done: { name: 'shopping' }, sent: tr('از موجودی کم شد.', 'Deducted from stock.') },
})

const units = ['pcs', 'g', 'ml', 'kg', 'l']

export function ConfirmView({ purpose, photoId, initialDrafts, note, onOpen }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>(initialDrafts)
  const [picked, setPicked] = useState('')
  const [pickedQty, setPickedQty] = useState('')
  const [error, setError] = useState('')
  const [adderError, setAdderError] = useState('')
  const [pending, setPending] = useState(false)
  const [creating, setCreating] = useState<{ key: string; name: string; unit: string } | null>(null)
  const catalogQuery = useCatalogAll()
  const catalog = catalogQuery.data ?? []
  const client = useQueryClient()
  const toast = useToast()

  const label = copy()[purpose]
  const open = drafts.filter((draft) => !complete(draft)).length
  const ready = drafts.length > 0 && open === 0
  const receiptTotal = drafts.reduce((sum, draft) => sum + (draft.price ? Number(draft.price) : 0), 0)

  function patch(key: string, partial: Partial<Draft>) {
    setDrafts((rows) => rows.map((row) => (row.key === key ? { ...row, ...partial } : row)))
  }

  function choose(key: string, row: Ingredient) {
    // A line the user fixed by hand is as sure as it gets.
    patch(key, { ingredient_id: row.ingredient_id, name_fa: row.name_fa, unit: row.unit, confidence: 1 })
  }

  function assign(key: string, value: string) {
    if (!value) {
      patch(key, { ingredient_id: null, name_fa: tr('انتخاب نشده', 'Not selected'), unit: 'pcs' })
      return
    }
    const pickedRow = catalog.find((item) => item.ingredient_id === Number(value))
    if (pickedRow) choose(key, pickedRow)
  }

  function remove(key: string) {
    setDrafts((rows) => rows.filter((row) => row.key !== key))
  }

  async function createIngredient() {
    if (!creating) return
    const name = creating.name.trim()
    if (!name) {
      setError(tr('نام مادهٔ تازه لازم است.', 'The new ingredient needs a name.'))
      return
    }
    try {
      const made = await writeJson<Ingredient>('/api/catalog/ingredients', {
        name_fa: name,
        unit: creating.unit,
        category: 'other',
      })
      await client.invalidateQueries({ queryKey: ['catalog'] })
      choose(creating.key, made)
      setCreating(null)
      setError('')
      toast.show({ message: tr(`«${made.name_fa}» به فهرست مواد اضافه شد.`, `“${made.name_fa}” added to the ingredient list.`), tone: 'good' })
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : tr('ماده ساخته نشد', 'Could not create the ingredient'))
    }
  }

  function add() {
    const pickedRow = catalog.find((item) => item.ingredient_id === Number(picked))
    if (!pickedRow) {
      setAdderError(tr('اول یک ماده انتخاب کن.', 'Pick an ingredient first.'))
      return
    }
    if (!(Number(pickedQty) > 0)) {
      setAdderError(tr('مقدار باید بیشتر از صفر باشد.', 'Quantity must be greater than zero.'))
      return
    }
    if (drafts.some((row) => row.ingredient_id === pickedRow.ingredient_id)) {
      setAdderError(tr('این ماده همین حالا در فهرست است.', 'This ingredient is already in the list.'))
      return
    }
    setAdderError('')
    setDrafts((rows) => [
      ...rows,
      {
        key: `manual-${pickedRow.ingredient_id}`,
        ingredient_id: pickedRow.ingredient_id,
        name_fa: pickedRow.name_fa,
        unit: pickedRow.unit,
        qty: pickedQty,
        raw_label: '',
      },
    ])
    setPicked('')
    setPickedQty('')
  }

  async function submit() {
    if (!ready || pending) return
    setError('')
    setPending(true)
    const items = drafts.flatMap((draft) =>
      draft.ingredient_id === null ? [] : [{ ingredient_id: draft.ingredient_id, qty: draft.qty }],
    )
    try {
      const outcome =
        purpose === 'cook'
          ? await sendOrQueue('/api/pantry/cooks', { photo_id: photoId, items }, label.title)
          : await sendOrQueue(
              '/api/pantry/restocks',
              { photo_id: photoId, reason: purpose === 'receipt' ? 'RECEIPT' : 'RESTOCK_PHOTO', items },
              label.title,
            )
      if (outcome === 'sent') {
        void invalidateKitchen(client)
        tap('success')
        toast.show({ message: label.sent, tone: 'good' })
      } else {
        toast.show({ message: tr('آفلاینی؛ با وصل شدن اینترنت ثبت می‌شود.', 'You\'re offline; it will be saved once you reconnect.'), tone: 'warn' })
      }
      onOpen(label.done)
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : tr('ثبت انجام نشد', 'Could not save'))
      setPending(false)
    }
  }

  const catalogMissing = catalogQuery.isError && catalogQuery.data === undefined

  return (
    <>
      <section className="confirm-hero">
        <h1>{label.title}</h1>
        <p>
          {drafts.length === 0
            ? tr('هنوز سطری نیست', 'No lines yet')
            : tr(
                `${toman(String(drafts.length))} سطر${open > 0 ? ` · ${toman(String(open))} ناقص` : ' · آمادهٔ ثبت'}`,
                `${toman(String(drafts.length))} ${drafts.length === 1 ? 'line' : 'lines'}${open > 0 ? ` · ${toman(String(open))} incomplete` : ' · ready to save'}`,
              )}
          {receiptTotal > 0 ? tr(` · جمع رسید ${toman(String(receiptTotal))} ریال`, ` · receipt total ${toman(String(receiptTotal))} rials`) : ''}
        </p>
      </section>

      {note ? <p className="cook-note">{note}</p> : null}
      {catalogMissing ? (
        <Status>
          {tr('فهرست مواد خوانده نشد.', 'Could not load the ingredient list.')}{' '}
          <Button tone="plain" onClick={() => void catalogQuery.refetch()}>
            {tr('تلاش دوباره', 'Try again')}
          </Button>
        </Status>
      ) : null}
      {error ? <Status>{error}</Status> : null}
      {adderError ? <Status>{adderError}</Status> : null}

      <ul className="drafts">
        {drafts.map((draft) => {
          const sure = confidenceOf(draft)
          return (
            <li key={draft.key} className={`draft${complete(draft) ? '' : ' open'}`}>
              <div className="draft-top">
                <strong>{draft.name_fa}</strong>
                {sure ? (
                  <span className="chip" data-tone={sure.tone === 'bad' ? 'accent' : sure.tone} data-testid="confidence">
                    {sure.label}
                  </span>
                ) : null}
              </div>
              <small className="sub">
                {draft.raw_label ? tr(`خوانده شد: ${draft.raw_label}`, `Read: ${draft.raw_label}`) : tr('دستی', 'Manual')}
                {draft.price ? tr(` · ${toman(draft.price)} ریال`, ` · ${toman(draft.price)} rials`) : ''}
              </small>
              <div className="draft-row">
                <select
                  value={draft.ingredient_id === null ? '' : String(draft.ingredient_id)}
                  onChange={(event) => assign(draft.key, event.target.value)}
                  aria-label={tr('ماده', 'Ingredient')}
                >
                  <option value="">{tr('انتخاب ماده', 'Choose ingredient')}</option>
                  {catalog.map((item) => (
                    <option key={item.ingredient_id} value={item.ingredient_id}>
                      {item.name_fa}
                    </option>
                  ))}
                </select>
                <input
                  value={draft.qty}
                  onChange={(event) => patch(draft.key, { qty: event.target.value })}
                  inputMode="decimal"
                  dir="ltr"
                  aria-label={tr('مقدار', 'Quantity')}
                  placeholder={tr('مقدار', 'Quantity')}
                />
                <button type="button" className="drop" aria-label={tr('حذف سطر', 'Remove line')} onClick={() => remove(draft.key)}>
                  ×
                </button>
              </div>
              {draft.ingredient_id !== null ? (
                <small className="sub">{unitLabel[draft.unit] ?? draft.unit}</small>
              ) : creating?.key === draft.key ? (
                <div className="draft-row">
                  <input
                    value={creating.name}
                    onChange={(event) => setCreating({ ...creating, name: event.target.value })}
                    aria-label={tr('نام مادهٔ تازه', 'New ingredient name')}
                  />
                  <select
                    value={creating.unit}
                    onChange={(event) => setCreating({ ...creating, unit: event.target.value })}
                    aria-label={tr('واحد مادهٔ تازه', 'New ingredient unit')}
                  >
                    {units.map((unit) => (
                      <option key={unit} value={unit}>
                        {unitLabel[unit] ?? unit}
                      </option>
                    ))}
                  </select>
                  <Button tone="accent" onClick={() => void createIngredient()}>
                    {tr('بساز', 'Create')}
                  </Button>
                </div>
              ) : (
                <Button
                  tone="plain"
                  onClick={() => setCreating({ key: draft.key, name: draft.raw_label.replace(/[\d.,٬،x×*]+/g, ' ').trim(), unit: 'pcs' })}
                >
                  <IconPlus size={13} />
                  {tr('ساخت مادهٔ تازه از این سطر', 'Create a new ingredient from this line')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>

      {drafts.length === 0 ? <EmptyCard title={tr('چیزی خوانده نشد', 'Nothing was read')} body={tr('می‌توانی قلم‌ها را دستی اضافه کنی.', 'You can add items manually.')} /> : null}

      <div className="composer">
        <div className="composer-head">
          <IconPlus size={13} />
          {tr('افزودن دستی', 'Add manually')}
        </div>
        <div className="composer-row">
          <select value={picked} onChange={(event) => setPicked(event.target.value)} aria-label={tr('ماده', 'Ingredient')}>
            <option value="">{tr('انتخاب ماده', 'Choose ingredient')}</option>
            {catalog.map((item) => (
              <option key={item.ingredient_id} value={item.ingredient_id}>
                {item.name_fa}
              </option>
            ))}
          </select>
          <input
            value={pickedQty}
            onChange={(event) => setPickedQty(event.target.value)}
            inputMode="decimal"
            dir="ltr"
            placeholder={tr('مقدار', 'Quantity')}
            aria-label={tr('مقدار', 'Quantity')}
          />
        </div>
        <Button tone="ghost" block onClick={add}>
          <IconPlus size={15} />
          {tr('افزودن به فهرست', 'Add to list')}
        </Button>
      </div>

      <Button tone="accent" block size="lg" disabled={!ready || pending} onClick={() => void submit()}>
        {pending ? tr('در حال ثبت', 'Saving') : ready ? label.action : tr('سطرهای ناقص را کامل کن', 'Complete the unfinished lines')}
        {ready && !pending ? <IconCheck size={17} /> : <IconSparkle size={17} />}
      </Button>
    </>
  )
}
