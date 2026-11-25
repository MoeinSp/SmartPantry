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
import {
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

const statusOptions: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'همه' },
  { id: 'low', label: statusLabel.low },
  { id: 'expiring', label: statusLabel.expiring },
  { id: 'expired', label: statusLabel.expired },
]

const sortOptions: { value: Sort; label: string }[] = [
  { value: 'expiry', label: 'زودتر منقضی' },
  { value: 'name', label: 'نام' },
  { value: 'quantity', label: 'مقدار' },
]

const statusTone: Record<StockStatus, 'good' | 'warn' | 'accent' | undefined> = {
  ok: undefined,
  low: 'warn',
  expiring: 'warn',
  expired: 'accent',
}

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
      toast.show({ message: bulk === 'move' ? 'جابهجا شد' : 'دورریز ثبت شد', tone: 'good' })
      setBulk(null)
      stopSelecting()
    } catch (failure) {
      tap('warn')
      setBulkError(failure instanceof Error ? failure.message : 'ثبت انجام نشد')
    }
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>موجودی</h1>
          <p className="sub">
            {allQuery.data ? `${toman(all.length)} قلم` : 'فهرست موجودی'}
            {counts.expiring + counts.expired > 0 ? ` · ${toman(counts.expiring + counts.expired)} نزدیک یا گذشته از انقضا` : ''}
          </p>
        </div>
        <button type="button" className="pill-count" onClick={() => onOpen({ name: 'ingredients' })}>
          کاتالوگ
          <IconChevronLeft size={13} />
        </button>
      </div>

      <div className="captures">
        <CaptureButton purpose="product" className="capture" onOpen={onOpen}>
          <span className="mark" aria-hidden="true">
            <IconPlus size={17} />
          </span>
          <span>
            <strong>عکس محصول</strong>
            <small>بعد از تأیید به موجودی اضافه میشود</small>
          </span>
        </CaptureButton>
        <CaptureButton purpose="cook" className="capture out" onOpen={onOpen}>
          <span className="mark" aria-hidden="true">
            <IconMinus size={17} />
          </span>
          <span>
            <strong>عکس پخت</strong>
            <small>مواد مصرفشده از موجودی کم میشود</small>
          </span>
        </CaptureButton>
      </div>

      <div className="pantry-tools">
        <Button tone="plain" onClick={() => setScanning(true)}>
          <IconScan size={16} />
          اسکن بارکد
        </Button>
        <Button tone="plain" onClick={() => onOpen({ name: 'history' })}>
          <IconHistory size={16} />
          تاریخچه
        </Button>
        <Button tone="plain" onClick={() => onOpen({ name: 'locations' })}>
          <IconPin size={16} />
          محلها
        </Button>
      </div>

      <div className="pantry-filters">
        <label className="field">
          <span>جستجو</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="نام ماده" maxLength={60} />
        </label>
        <Segment value={status} options={statusOptions} onChange={setStatus} label="وضعیت" />
        <div className="filter-row">
          <Select
            label="محل"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            options={[{ value: '', label: 'همه' }, ...locations.map((loc) => ({ value: String(loc.location_id), label: loc.name }))]}
          />
          <Select
            label="دسته"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[{ value: '', label: 'همه' }, ...categories.map((c) => ({ value: c, label: categoryLabel[c] ?? c }))]}
          />
          <Select label="ترتیب" value={sort} onChange={(e) => setSort(e.target.value as Sort)} options={sortOptions} />
        </div>
      </div>

      <QueryState queries={[stocksQuery]} rows={4} errorBody="موجودی را نتوانستیم بخوانیم." />

      {stocksQuery.data ? (
        stocks.length === 0 ? (
          all.length === 0 ? (
            <EmptyState title="موجودی خالی است" body="با عکس محصول یا اسکن بارکد اولین قلمها را اضافه کن." />
          ) : (
            <EmptyState title="چیزی پیدا نشد" body="فیلترها را عوض کن." />
          )
        ) : (
          <section className="block">
            <div className="select-bar">
              {selecting ? (
                <>
                  <span>{toman(selected.size)} انتخاب شده</span>
                  <Button tone="plain" onClick={stopSelecting}>
                    لغو
                  </Button>
                </>
              ) : (
                <Button tone="plain" onClick={() => setSelecting(true)}>
                  <IconCheck size={15} />
                  انتخاب چندتایی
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
                      onClick={() => (selecting ? toggle(stock) : onOpen({ name: 'stock', id: stock.ingredient_id }))}
                    >
                      {selecting ? <span className={`check${chosen ? ' on' : ''}`} aria-hidden="true">{chosen ? <IconCheck size={13} /> : null}</span> : null}
                      <span className="jar-body small" style={{ ['--tint' as string]: tintForName(stock.name_fa, stock.unit), ['--fill' as string]: relativeFreshness(stock.quantity, stock.min_threshold) }} />
                      <span className="stock-main">
                        <strong>{stock.name_fa}</strong>
                        <span className="sub">
                          {toman(stock.quantity)} {unitLabel[stock.unit] ?? stock.unit}
                          {stock.batch_count > 1 ? ` · ${toman(stock.batch_count)} بچ` : ''}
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
            انتقال
          </Button>
          <Button
            tone="ink"
            onClick={() => {
              setBulkError('')
              setBulk('discard')
            }}
          >
            <IconTrash size={16} />
            دورریز
          </Button>
        </div>
      ) : null}

      <BottomSheet open={bulk === 'move'} onClose={() => setBulk(null)} title="انتقال گروهی">
        <form
          className="sheet-form"
          onSubmit={(event) => {
            event.preventDefault()
            void runBulk()
          }}
        >
          <p className="sub">{toman(chosenBatches.length)} بچ از {toman(selected.size)} قلم جابهجا میشود.</p>
          <Select
            label="به"
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
            options={locations.map((loc) => ({ value: String(loc.location_id), label: loc.name }))}
          />
          {bulkError ? <Status>{bulkError}</Status> : null}
          <Button type="submit" tone="accent" block disabled={chosenBatches.length === 0}>
            انتقال
          </Button>
        </form>
      </BottomSheet>

      <Dialog
        open={bulk === 'discard'}
        onClose={() => setBulk(null)}
        title="دورریز گروهی"
        actions={
          <>
            <Button tone="plain" onClick={() => setBulk(null)}>
              لغو
            </Button>
            <Button tone="ink" onClick={() => void runBulk()} disabled={chosenBatches.length === 0}>
              دور بریز
            </Button>
          </>
        }
      >
        <p>همهٔ موجودی {toman(selected.size)} قلم انتخابشده به‌عنوان دورریز ثبت میشود.</p>
        {bulkError ? <Status>{bulkError}</Status> : null}
      </Dialog>

      {/* Mounted only while open, so every scan starts from a clean sheet. */}
      {scanning ? (
        <ScanSheet open onClose={() => setScanning(false)} onFound={(id) => onOpen({ name: 'stock', id })} />
      ) : null}
    </>
  )
}
