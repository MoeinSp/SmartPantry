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
import type { View } from '../lib/types'

type Sheet =
  | { kind: 'add' }
  | { kind: 'adjust' }
  | { kind: 'edit'; batch: Batch }
  | { kind: 'move'; batch: Batch }
  | { kind: 'discard'; batch: Batch }
  | null

function expiryText(batch: Batch): string {
  if (batch.days_left === null) return 'بدون تاریخ انقضا'
  if (batch.days_left < 0) return `${toman(-batch.days_left)} روز از انقضا گذشته`
  if (batch.days_left === 0) return 'امروز منقضی میشود'
  return `${toman(batch.days_left)} روز مانده`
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
      setError(failure instanceof Error ? failure.message : 'ثبت انجام نشد')
    }
  }

  function submit() {
    if (!sheet) return
    if (sheet.kind === 'add') {
      void run(
        () =>
          actions.restock.mutateAsync({
            ingredientId: id,
            qty,
            expiresOn: expires || undefined,
            locationId: target ? Number(target) : undefined,
          }),
        'به موجودی اضافه شد',
      )
    } else if (sheet.kind === 'adjust') {
      void run(
        () => actions.adjust.mutateAsync({ ingredientId: id, quantity: qty, minThreshold: threshold || undefined, note }),
        'مقدار تنظیم شد',
      )
    } else if (sheet.kind === 'edit') {
      void run(
        () =>
          actions.updateBatch.mutateAsync({
            id: sheet.batch.batch_id,
            patch: expires ? { expires_on: expires } : { clear_expiry: true },
          }),
        'تاریخ انقضا ذخیره شد',
      )
    } else if (sheet.kind === 'move') {
      void run(
        () =>
          actions.updateBatch.mutateAsync({
            id: sheet.batch.batch_id,
            patch: { location_id: Number(target), qty: qty === sheet.batch.quantity ? null : qty },
          }),
        'جابهجا شد',
      )
    } else {
      void run(
        () => actions.discardBatch.mutateAsync({ id: sheet.batch.batch_id, reason: 'WASTE', note }),
        'دورریز ثبت شد',
      )
    }
  }

  const titles: Record<NonNullable<Sheet>['kind'], string> = {
    add: 'افزودن بچ',
    adjust: 'تنظیم دستی مقدار',
    edit: 'ویرایش تاریخ انقضا',
    move: 'انتقال به محل دیگر',
    discard: 'ثبت دورریز',
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{stock?.name_fa ?? 'موجودی'}</h1>
          {stock ? (
            <p className="sub">
              {toman(stock.quantity)} {unit} · آستانه {toman(stock.min_threshold)} · {statusLabel[stock.status]}
            </p>
          ) : null}
        </div>
        {stock ? (
          <Button tone="plain" onClick={() => open({ kind: 'adjust' })}>
            <IconEdit size={15} />
            تنظیم
          </Button>
        ) : null}
      </div>

      <QueryState queries={[stocksQuery, batchesQuery, locationsQuery]} rows={3} errorBody="این قلم را نتوانستیم بخوانیم." />

      {batchesQuery.data && locationsQuery.data ? (
        <section className="block">
          <BlockHead title="بچها (اول آنچه زودتر منقضی میشود)" />
          {batches.length === 0 ? (
            <EmptyState title="چیزی نمانده" body="یک بچ تازه اضافه کن." />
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
                    <button type="button" className="icon-btn" aria-label="ویرایش انقضا" onClick={() => open({ kind: 'edit', batch })}>
                      <IconEdit size={16} />
                    </button>
                    <button type="button" className="icon-btn" aria-label="انتقال" onClick={() => open({ kind: 'move', batch })}>
                      <IconMove size={16} />
                    </button>
                    <button type="button" className="icon-btn" aria-label="دورریز" onClick={() => open({ kind: 'discard', batch })}>
                      <IconTrash size={16} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Button tone="accent" block onClick={() => open({ kind: 'add' })}>
            <IconPlus size={16} />
            افزودن بچ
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
            <FloatField label={`مقدار (${unit})`} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} required />
          ) : null}
          {sheet?.kind === 'adjust' ? (
            <FloatField label="آستانهٔ کمبود" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          ) : null}
          {sheet?.kind === 'add' || sheet?.kind === 'edit' ? (
            <FloatField label="تاریخ انقضا" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          ) : null}
          {sheet?.kind === 'add' || sheet?.kind === 'move' ? (
            <Select
              label="محل نگهداری"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              options={locations.map((loc) => ({ value: String(loc.location_id), label: loc.name }))}
            />
          ) : null}
          {sheet?.kind === 'adjust' || sheet?.kind === 'discard' ? (
            <FloatField label="دلیل (اختیاری)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          ) : null}
          {sheet?.kind === 'discard' ? (
            <p className="sub">
              {toman(sheet.batch.quantity)} {unit} از {locationName(locations, sheet.batch.location_id)} دور ریخته میشود.
            </p>
          ) : null}
          {error ? <Status>{error}</Status> : null}
          <Button type="submit" tone={sheet?.kind === 'discard' ? 'ink' : 'accent'} block>
            {sheet?.kind === 'discard' ? 'ثبت دورریز' : 'ذخیره'}
          </Button>
        </form>
      </BottomSheet>
    </>
  )
}
