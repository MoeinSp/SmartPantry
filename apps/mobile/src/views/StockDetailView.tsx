import { useState } from 'react'
import { toman, unitLabel } from '../lib/format'
import { IconEdit, IconMove, IconPlus, IconTrash } from '../lib/icons'
import { BlockHead, Button, FloatField, Status } from '../components/ui'
import { Chip, EmptyState, Select } from '../components/controls'
import { BottomSheet } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import { useToast } from '../components/toast'
import { useFilteredStocks } from '../lib/pantry'
import { kindLabel, statusLabel, useBatches, useLocations, usePantryActions, type Batch, type Location } from '../lib/pantry'
import { tap } from '../lib/native'
import { tr } from '../lib/i18n'
import { latinDigits } from '../lib/recipes'
import type { View } from '../lib/types'

type Sheet =
  | { kind: 'add' }
  | { kind: 'adjust' }
  | { kind: 'edit'; batch: Batch }
  | { kind: 'move'; batch: Batch }
  | { kind: 'discard'; batch: Batch }
  | null

const days = (count: number) => (count === 1 ? 'day' : 'days')

function expiryText(batch: Batch): string {
  if (batch.days_left === null) return tr('بدون تاریخ انقضا', 'No expiry date')
  if (batch.days_left < 0) {
    const past = -batch.days_left
    return tr(`${toman(past)} روز از انقضا گذشته`, `Expired ${toman(past)} ${days(past)} ago`)
  }
  if (batch.days_left === 0) return tr('امروز منقضی می‌شود', 'Expires today')
  return tr(`${toman(batch.days_left)} روز مانده`, `${toman(batch.days_left)} ${days(batch.days_left)} left`)
}

function expiryTone(batch: Batch): 'good' | 'warn' | 'accent' | undefined {
  if (batch.days_left === null) return undefined
  if (batch.days_left < 0) return 'accent'
  if (batch.days_left <= 3) return 'warn'
  return 'good'
}

const locationName = (locations: Location[], id: number) => {
  const found = locations.find((loc) => loc.location_id === id)
  return found ? found.name || kindLabel[found.kind as keyof typeof kindLabel] : '—'
}

export function StockDetailView({ id }: { id: number; onOpen: (view: View) => void }) {
  const stocksQuery = useFilteredStocks({})
  const batchesQuery = useBatches(id)
  const locationsQuery = useLocations()
  const actions = usePantryActions()
  const toast = useToast()
  const [sheet, setSheet] = useState<Sheet>(null)
  const [error, setError] = useState('')
  const [qty, setQty] = useState('')
  const [threshold, setThreshold] = useState('')
  const [expires, setExpires] = useState('')
  const [note, setNote] = useState('')
  const [target, setTarget] = useState('')

  const stock = stocksQuery.data?.find((row) => row.ingredient_id === id)
  const batches = batchesQuery.data ?? []
  const locations = locationsQuery.data ?? []
  const unit = stock ? unitLabel[stock.unit] ?? stock.unit : ''

  function open(next: Sheet) {
    setError('')
    setNote('')
    if (next?.kind === 'adjust') {
      setQty(stock?.quantity ?? '')
      setThreshold(stock?.min_threshold ?? '')
    } else if (next?.kind === 'edit') {
      setExpires(next.batch.expires_on ?? '')
      setQty('')
    } else if (next?.kind === 'move') {
      setTarget(String(locations.find((loc) => loc.location_id !== next.batch.location_id)?.location_id ?? ''))
      setQty(next.batch.quantity)
    } else {
      setQty('')
      setExpires('')
      setTarget(String(locations[0]?.location_id ?? ''))
    }
    setSheet(next)
  }

  async function run(task: () => Promise<unknown>, message: string) {
    setError('')
    try {
      await task()
      tap('success')
      toast.show({ message, tone: 'good' })
      setSheet(null)
    } catch (failure) {
      tap('warn')
      setError(failure instanceof Error ? serverMessage(failure.message) : tr('ثبت انجام نشد', "Couldn't save"))
    }
  }

  function submit() {
    if (!sheet) return
    if (sheet.kind === 'add') {
      void run(
        () =>
          actions.restock.mutateAsync({
            ingredientId: id,
            qty: latinDigits(qty),
            expiresOn: expires || undefined,
            locationId: target ? Number(target) : undefined,
          }),
        tr('به موجودی اضافه شد', 'Added to stock'),
      )
    } else if (sheet.kind === 'adjust') {
      void run(
        () => actions.adjust.mutateAsync({ ingredientId: id, quantity: latinDigits(qty), minThreshold: latinDigits(threshold) || undefined, note }),
        tr('مقدار تنظیم شد', 'Quantity updated'),
      )
    } else if (sheet.kind === 'edit') {
      void run(
        () =>
          actions.updateBatch.mutateAsync({
            id: sheet.batch.batch_id,
            patch: expires ? { expires_on: expires } : { clear_expiry: true },
          }),
        tr('تاریخ انقضا ذخیره شد', 'Expiry date saved'),
      )
    } else if (sheet.kind === 'move') {
      const amount = Number(latinDigits(qty))
      const held = Number(sheet.batch.quantity)
      if (!Number.isFinite(amount) || amount <= 0) {
        setError(tr('مقدار را به عدد و بیشتر از صفر وارد کن.', 'Enter a quantity above zero.'))
        return
      }
      if (amount > held) {
        setError(
          tr(
            `این بچ فقط ${toman(held)} ${unit} دارد؛ بیشتر از این نمی‌شود جابه‌جا کرد.`,
            `This batch only holds ${toman(held)} ${unit}; you can't move more than that.`,
          ),
        )
        return
      }
      void run(
        () =>
          actions.updateBatch.mutateAsync({
            id: sheet.batch.batch_id,
            patch: { location_id: Number(target), qty: amount === held ? null : String(amount) },
          }),
        tr('جابه‌جا شد', 'Moved'),
      )
    } else {
      void run(
        () => actions.discardBatch.mutateAsync({ id: sheet.batch.batch_id, reason: 'WASTE', note }),
        tr('دورریز ثبت شد', 'Waste recorded'),
      )
    }
  }

  const titles: Record<NonNullable<Sheet>['kind'], string> = {
    add: tr('افزودن بچ', 'Add batch'),
    adjust: tr('تنظیم دستی مقدار', 'Adjust quantity'),
    edit: tr('ویرایش تاریخ انقضا', 'Edit expiry date'),
    move: tr('انتقال به محل دیگر', 'Move to another location'),
    discard: tr('ثبت دورریز', 'Record waste'),
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{stock?.name_fa ?? tr('موجودی', 'Stock')}</h1>
          {stock ? (
            <p className="sub">
              {toman(stock.quantity)} {unit} · {tr('آستانه', 'Threshold')} {toman(stock.min_threshold)} · {statusLabel[stock.status]}
            </p>
          ) : null}
        </div>
        {stock ? (
          <Button tone="plain" onClick={() => open({ kind: 'adjust' })}>
            <IconEdit size={15} />
            {tr('تنظیم', 'Adjust')}
          </Button>
        ) : null}
      </div>

      <QueryState queries={[stocksQuery, batchesQuery, locationsQuery]} rows={3} errorBody={tr('این قلم را نتوانستیم بخوانیم.', "We couldn't load this item.")} />

      {batchesQuery.data && locationsQuery.data ? (
        <section className="block">
          <BlockHead title={tr('بچ‌ها (اول آنچه زودتر منقضی می‌شود)', 'Batches (soonest to expire first)')} />
          {batches.length === 0 ? (
            <EmptyState title={tr('چیزی نمانده', 'None left')} body={tr('یک بچ تازه اضافه کن.', 'Add a new batch.')} />
          ) : (
            <ul className="panel batches">
              {batches.map((batch) => (
                <li key={batch.batch_id} className="batch-row">
                  <span className="batch-main">
                    <strong>
                      {toman(batch.quantity)} {unit}
                    </strong>
                    <span className="sub">{locationName(locations, batch.location_id)}</span>
                    <Chip tone={expiryTone(batch)}>{expiryText(batch)}</Chip>
                  </span>
                  <span className="batch-actions">
                    <button type="button" className="icon-btn" aria-label={tr('ویرایش انقضا', 'Edit expiry')} onClick={() => open({ kind: 'edit', batch })}>
                      <IconEdit size={16} />
                    </button>
                    <button type="button" className="icon-btn" aria-label={tr('انتقال', 'Move')} onClick={() => open({ kind: 'move', batch })}>
                      <IconMove size={16} />
                    </button>
                    <button type="button" className="icon-btn" aria-label={tr('دورریز', 'Discard')} onClick={() => open({ kind: 'discard', batch })}>
                      <IconTrash size={16} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Button tone="accent" block onClick={() => open({ kind: 'add' })}>
            <IconPlus size={16} />
            {tr('افزودن بچ', 'Add batch')}
          </Button>
        </section>
      ) : null}

      <BottomSheet open={sheet !== null} onClose={() => setSheet(null)} title={sheet ? titles[sheet.kind] : ''}>
        <form
          className="sheet-form"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          {sheet?.kind === 'add' || sheet?.kind === 'adjust' || sheet?.kind === 'move' ? (
            <FloatField label={tr(`مقدار (${unit})`, `Quantity (${unit})`)} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} required />
          ) : null}
          {sheet?.kind === 'move' ? (
            <p className="sub">
              {tr(
                `در این بچ ${toman(sheet.batch.quantity)} ${unit} هست؛ برای جابه‌جایی بخشی از آن، مقدار کمتری بنویس.`,
                `This batch holds ${toman(sheet.batch.quantity)} ${unit}; enter less to move only part of it.`,
              )}
            </p>
          ) : null}
          {sheet?.kind === 'adjust' ? (
            <FloatField label={tr('آستانهٔ کمبود', 'Low-stock threshold')} inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          ) : null}
          {sheet?.kind === 'add' || sheet?.kind === 'edit' ? (
            <FloatField label={tr('تاریخ انقضا', 'Expiry date')} type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          ) : null}
          {sheet?.kind === 'add' || sheet?.kind === 'move' ? (
            <Select
              label={tr('محل نگهداری', 'Storage location')}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              options={locations.map((loc) => ({ value: String(loc.location_id), label: loc.name }))}
            />
          ) : null}
          {sheet?.kind === 'adjust' || sheet?.kind === 'discard' ? (
            <FloatField label={tr('دلیل (اختیاری)', 'Reason (optional)')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          ) : null}
          {sheet?.kind === 'discard' ? (
            <p className="sub">
              {tr(
                `${toman(sheet.batch.quantity)} ${unit} از ${locationName(locations, sheet.batch.location_id)} دور ریخته می‌شود.`,
                `${toman(sheet.batch.quantity)} ${unit} from ${locationName(locations, sheet.batch.location_id)} will be discarded.`,
              )}
            </p>
          ) : null}
          {error ? <Status>{error}</Status> : null}
          <Button type="submit" tone={sheet?.kind === 'discard' ? 'ink' : 'accent'} block>
            {sheet?.kind === 'discard' ? tr('ثبت دورریز', 'Record waste') : tr('ذخیره', 'Save')}
          </Button>
        </form>
      </BottomSheet>
    </>
  )
}

/** The API's English messages for this screen, in the reader's language. */
function serverMessage(message: string): string {
  if (message === 'cannot move more than the batch holds') return tr('بیشتر از مقدار این بچ نمی‌شود جابه‌جا کرد.', "You can't move more than this batch holds.")
  if (message === 'quantity must be positive') return tr('مقدار را به عدد و بیشتر از صفر وارد کن.', 'Enter a quantity above zero.')
  if (message === 'quantity cannot be negative') return tr('مقدار نمی‌تواند منفی باشد.', "Quantity can't be negative.")
  return message
}
