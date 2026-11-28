import { useMemo, useState } from 'react'
import { categoryLabel, relativeFreshness, tintForName, toman, unitLabel } from '../lib/format'
import { IconCheck, IconChevronLeft, IconHistory, IconMinus, IconMove, IconPin, IconPlus, IconScan, IconTrash } from '../lib/icons'
import { Button, Meter, Segment, Status } from '../components/ui'
import { Chip, EmptyState, Select } from '../components/controls'
import { BottomSheet, Dialog } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import { CaptureButton } from '../components/CaptureButton'
import { ScanSheet } from '../components/ScanSheet'
import { useToast } from '../components/toast'
import { tap } from '../lib/native'
import { tr } from '../lib/i18n'
import {
  prefetchBatches,
  statusLabel,
  useBatches,
  useFilteredStocks,
  useLocations,
  usePantryActions,
  type StockFilter,
  type StockStatus,
} from '../lib/pantry'
import type { Stock, View } from '../lib/types'

type StatusFilter = 'all' | StockStatus
type Sort = NonNullable<StockFilter['sort']>

function statusOptions(): { id: StatusFilter; label: string }[] {
  return [
    { id: 'all', label: tr('همه', 'All') },
    { id: 'low', label: statusLabel.low },
    { id: 'expiring', label: statusLabel.expiring },
    { id: 'expired', label: statusLabel.expired },
  ]
}

function sortOptions(): { value: Sort; label: string }[] {
  return [
    { value: 'expiry', label: tr('زودتر منقضی', 'Expiring first') },
    { value: 'name', label: tr('نام', 'Name') },
    { value: 'quantity', label: tr('مقدار', 'Quantity') },
  ]
}

const statusTone: Record<StockStatus, 'good' | 'warn' | 'accent' | undefined> = {
  ok: undefined,
  low: 'warn',
  expiring: 'warn',
  expired: 'accent',
}

const items = (count: number) => (count === 1 ? 'item' : 'items')

export function PantryView({ onOpen }: { onOpen: (view: View) => void }) {
  const [status, setStatus] = useState<StatusFilter>('all')
  const [location, setLocation] = useState('')
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState<Sort>('expiry')
  const [q, setQ] = useState('')
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulk, setBulk] = useState<'move' | 'discard' | null>(null)
  const [moveTo, setMoveTo] = useState('')
  const [bulkError, setBulkError] = useState('')
  const [scanning, setScanning] = useState(false)

  const filter: StockFilter = {
    status: status === 'all' ? undefined : status,
    location_id: location ? Number(location) : undefined,
    category: category || undefined,
    q: q.trim() || undefined,
    sort,
  }
  const stocksQuery = useFilteredStocks(filter)
  const allQuery = useFilteredStocks({})
  const locationsQuery = useLocations()
  const batchesQuery = useBatches()
  const actions = usePantryActions()
  const toast = useToast()

  const stocks = stocksQuery.data ?? []
  const all = allQuery.data ?? []
  const locations = locationsQuery.data ?? []
  const categories = useMemo(() => [...new Set((allQuery.data ?? []).map((row) => row.category))].sort(), [allQuery.data])
  const counts = {
    low: all.filter((row) => row.status === 'low').length,
    expiring: all.filter((row) => row.status === 'expiring').length,
    expired: all.filter((row) => row.status === 'expired').length,
  }
  const chosenBatches = (batchesQuery.data ?? []).filter((batch) => selected.has(batch.ingredient_id))
  const late = counts.expiring + counts.expired

  function toggle(stock: Stock) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(stock.ingredient_id)) next.delete(stock.ingredient_id)
      else next.add(stock.ingredient_id)
      return next
    })
  }

  function stopSelecting() {
    setSelecting(false)
    setSelected(new Set())
  }

  async function runBulk() {
    if (!bulk || chosenBatches.length === 0) return
    setBulkError('')
    try {
      await actions.bulk.mutateAsync({
        action: bulk,
        batch_ids: chosenBatches.map((batch) => batch.batch_id),
        location_id: bulk === 'move' ? Number(moveTo) : null,
        reason: bulk === 'discard' ? 'WASTE' : 'MANUAL',
        note: null,
      })
      tap('success')
      toast.show({ message: bulk === 'move' ? tr('جابه‌جا شد', 'Moved') : tr('دورریز ثبت شد', 'Waste recorded'), tone: 'good' })
      setBulk(null)
      stopSelecting()
    } catch (failure) {
      tap('warn')
      setBulkError(failure instanceof Error ? failure.message : tr('ثبت انجام نشد', "Couldn't save"))
    }
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{tr('موجودی', 'Pantry')}</h1>
          <p className="sub">
            {allQuery.data ? tr(`${toman(all.length)} قلم`, `${toman(all.length)} ${items(all.length)}`) : tr('فهرست موجودی', 'Stock list')}
            {late > 0 ? tr(` · ${toman(late)} نزدیک یا گذشته از انقضا`, ` · ${toman(late)} expiring or expired`) : ''}
          </p>
        </div>
        <button type="button" className="pill-count" onClick={() => onOpen({ name: 'ingredients' })}>
          {tr('کاتالوگ', 'Catalog')}
          <IconChevronLeft size={13} />
        </button>
      </div>

      <div className="captures">
        <CaptureButton purpose="product" className="capture" onOpen={onOpen}>
          <span className="mark" aria-hidden="true">
            <IconPlus size={17} />
          </span>
          <span>
            <strong>{tr('عکس محصول', 'Product photo')}</strong>
            <small>{tr('بعد از تأیید به موجودی اضافه می‌شود', 'Added to stock once you confirm')}</small>
          </span>
        </CaptureButton>
        <CaptureButton purpose="cook" className="capture out" onOpen={onOpen}>
          <span className="mark" aria-hidden="true">
            <IconMinus size={17} />
          </span>
          <span>
            <strong>{tr('عکس پخت', 'Cooking photo')}</strong>
            <small>{tr('مواد مصرف‌شده از موجودی کم می‌شود', 'Used ingredients are taken out of stock')}</small>
          </span>
        </CaptureButton>
      </div>

      <div className="pantry-tools">
        <Button tone="plain" onClick={() => setScanning(true)}>
          <IconScan size={16} />
          {tr('اسکن بارکد', 'Scan barcode')}
        </Button>
        <Button tone="plain" onClick={() => onOpen({ name: 'history' })}>
          <IconHistory size={16} />
          {tr('تاریخچه', 'History')}
        </Button>
        <Button tone="plain" onClick={() => onOpen({ name: 'locations' })}>
          <IconPin size={16} />
          {tr('محل‌ها', 'Locations')}
        </Button>
      </div>

      <div className="pantry-filters">
        <label className="field">
          <span>{tr('جستجو', 'Search')}</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('نام ماده', 'Ingredient name')} maxLength={60} />
        </label>
        <Segment value={status} options={statusOptions()} onChange={setStatus} label={tr('وضعیت', 'Status')} />
        <div className="filter-row">
          <Select
            label={tr('محل', 'Location')}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            options={[{ value: '', label: tr('همه', 'All') }, ...locations.map((loc) => ({ value: String(loc.location_id), label: loc.name }))]}
          />
          <Select
            label={tr('دسته', 'Category')}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[{ value: '', label: tr('همه', 'All') }, ...categories.map((c) => ({ value: c, label: categoryLabel[c] ?? c }))]}
          />
          <Select label={tr('ترتیب', 'Sort')} value={sort} onChange={(e) => setSort(e.target.value as Sort)} options={sortOptions()} />
        </div>
      </div>

      <QueryState queries={[stocksQuery]} rows={4} errorBody={tr('موجودی را نتوانستیم بخوانیم.', "We couldn't load your stock.")} />

      {stocksQuery.data ? (
        stocks.length === 0 ? (
          all.length === 0 ? (
            <EmptyState
              title={tr('موجودی خالی است', 'Your pantry is empty')}
              body={tr('با عکس محصول یا اسکن بارکد اولین قلم‌ها را اضافه کن.', 'Add your first items with a product photo or a barcode scan.')}
            />
          ) : (
            <EmptyState title={tr('چیزی پیدا نشد', 'Nothing found')} body={tr('فیلترها را عوض کن.', 'Try different filters.')} />
          )
        ) : (
          <section className="block">
            <div className="select-bar">
              {selecting ? (
                <>
                  <span>{tr(`${toman(selected.size)} انتخاب شده`, `${toman(selected.size)} selected`)}</span>
                  <Button tone="plain" onClick={stopSelecting}>
                    {tr('لغو', 'Cancel')}
                  </Button>
                </>
              ) : (
                <Button tone="plain" onClick={() => setSelecting(true)}>
                  <IconCheck size={15} />
                  {tr('انتخاب چندتایی', 'Select multiple')}
                </Button>
              )}
            </div>
            <ul className="panel stock-list">
              {stocks.map((stock) => {
                const chosen = selected.has(stock.ingredient_id)
                return (
                  <li key={stock.ingredient_id}>
                    <button
                      type="button"
                      className={`stock-row${chosen ? ' chosen' : ''}`}
                      aria-pressed={selecting ? chosen : undefined}
                      onPointerDown={() => (selecting ? undefined : prefetchBatches(stock.ingredient_id))}
                      onClick={() => (selecting ? toggle(stock) : onOpen({ name: 'stock', id: stock.ingredient_id }))}
                    >
                      {selecting ? <span className={`check${chosen ? ' on' : ''}`} aria-hidden="true">{chosen ? <IconCheck size={13} /> : null}</span> : null}
                      <span className="jar-body small" style={{ ['--tint' as string]: tintForName(stock.name_fa, stock.unit), ['--fill' as string]: relativeFreshness(stock.quantity, stock.min_threshold) }} />
                      <span className="stock-main">
                        <strong>{stock.name_fa}</strong>
                        <span className="sub">
                          {toman(stock.quantity)} {unitLabel[stock.unit] ?? stock.unit}
                          {stock.batch_count > 1
                            ? tr(` · ${toman(stock.batch_count)} بچ`, ` · ${toman(stock.batch_count)} batches`)
                            : ''}
                        </span>
                        {stock.status === 'low' ? (
                          <span style={{ display: 'block', width: 90, marginTop: 5 }}>
                            <Meter value={relativeFreshness(stock.quantity, stock.min_threshold) * 100} tone="warn" />
                          </span>
                        ) : null}
                      </span>
                      {stock.status !== 'ok' ? <Chip tone={statusTone[stock.status]}>{statusLabel[stock.status]}</Chip> : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      ) : null}

      {selecting && selected.size > 0 ? (
        <div className="bulk-bar">
          <Button
            tone="plain"
            onClick={() => {
              setBulkError('')
              setMoveTo(String(locations[0]?.location_id ?? ''))
              setBulk('move')
            }}
          >
            <IconMove size={16} />
            {tr('انتقال', 'Move')}
          </Button>
          <Button
            tone="ink"
            onClick={() => {
              setBulkError('')
              setBulk('discard')
            }}
          >
            <IconTrash size={16} />
            {tr('دورریز', 'Discard')}
          </Button>
        </div>
      ) : null}

      <BottomSheet open={bulk === 'move'} onClose={() => setBulk(null)} title={tr('انتقال گروهی', 'Move selected')}>
        <form
          className="sheet-form"
          onSubmit={(event) => {
            event.preventDefault()
            void runBulk()
          }}
        >
          <p className="sub">
            {tr(
              `${toman(chosenBatches.length)} بچ از ${toman(selected.size)} قلم جابه‌جا می‌شود.`,
              `${toman(chosenBatches.length)} ${chosenBatches.length === 1 ? 'batch' : 'batches'} from ${toman(selected.size)} ${items(selected.size)} will be moved.`,
            )}
          </p>
          <Select
            label={tr('به', 'To')}
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
            options={locations.map((loc) => ({ value: String(loc.location_id), label: loc.name }))}
          />
          {bulkError ? <Status>{bulkError}</Status> : null}
          <Button type="submit" tone="accent" block disabled={chosenBatches.length === 0}>
            {tr('انتقال', 'Move')}
          </Button>
        </form>
      </BottomSheet>

      <Dialog
        open={bulk === 'discard'}
        onClose={() => setBulk(null)}
        title={tr('دورریز گروهی', 'Discard selected')}
        actions={
          <>
            <Button tone="plain" onClick={() => setBulk(null)}>
              {tr('لغو', 'Cancel')}
            </Button>
            <Button tone="ink" onClick={() => void runBulk()} disabled={chosenBatches.length === 0}>
              {tr('دور بریز', 'Discard')}
            </Button>
          </>
        }
      >
        <p>
          {tr(
            `همهٔ موجودی ${toman(selected.size)} قلم انتخاب‌شده به‌عنوان دورریز ثبت می‌شود.`,
            `All stock of the ${toman(selected.size)} selected ${items(selected.size)} will be recorded as waste.`,
          )}
        </p>
        {bulkError ? <Status>{bulkError}</Status> : null}
      </Dialog>

      {/* Mounted only while open, so every scan starts from a clean sheet. */}
      {scanning ? (
        <ScanSheet open onClose={() => setScanning(false)} onFound={(id) => onOpen({ name: 'stock', id })} />
      ) : null}
    </>
  )
}
