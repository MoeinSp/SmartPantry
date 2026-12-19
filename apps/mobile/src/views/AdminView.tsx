import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe, keys } from '../lib/queries'
import {
  byteSize,
  pricesCsv,
  priceUnit,
  readPricesCsv,
  shownPrice,
  storedPrice,
  useAdminActions,
  useAdminIngredients,
  useAdminStores,
  useAdminUsers,
  useAssistantSettings,
  useOverview,
  usePriceSync,
  useRelease,
  useSharedRecipe,
  useSharedRecipes,
  useStorePrices,
  useSystemInfo,
  uptimeParts,
  type AdminIngredient,
  type AssistantInput,
  type AssistantSettings,
  type AssistantTest,
  type SharedRecipe,
  type AdminUser,
  type IngredientInput,
  type PriceRow,
} from '../lib/admin'
import { categoryLabel, difficultyLabel, toman, unitLabel } from '../lib/format'
import { shamsi } from '../lib/dates'
import { tr } from '../lib/i18n'
import { latinDigits, tagLabel } from '../lib/recipes'
import { empty as emptyRecipe, formOf } from '../lib/recipeForm'
import { RecipeForm } from './RecipeEditView'
import { Button, FloatField, Status } from '../components/ui'
import { Select, Tabs } from '../components/controls'
import { BottomSheet, Dialog } from '../components/overlays'
import { useToast } from '../components/toast'

type Section = 'overview' | 'prices' | 'catalog' | 'recipes' | 'users' | 'settings' | 'system'

const CATEGORIES = ['produce', 'dairy', 'meat', 'seafood', 'grain', 'spice', 'pantry', 'beverage', 'other']
const UNITS = ['g', 'kg', 'ml', 'l', 'pcs']

function failure(error: unknown): string {
  return error instanceof Error && error.message ? error.message : tr('انجام نشد', 'Failed')
}

/** The admin panel: a page of its own at /admin, for accounts with is_admin. */
export function AdminView({ onExit }: { onExit: () => void }) {
  const me = useQuery({ queryKey: keys.me, queryFn: fetchMe })
  const [section, setSection] = useState<Section>('overview')

  if (me.isPending) return <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
  if (!me.data?.is_admin) {
    return (
      <div className="admin-denied">
        <h1>{tr('دسترسی نداری', 'No access')}</h1>
        <p>{tr('این بخش فقط برای مدیرهای SmartPantry است.', 'This area is for SmartPantry admins only.')}</p>
        <Button tone="accent" onClick={onExit}>
          {tr('بازگشت به برنامه', 'Back to the app')}
        </Button>
      </div>
    )
  }

  return (
    <div className="admin">
      <header className="admin-bar">
        <p className="admin-brand">
          SmartPantry <span>{tr('پنل مدیریت', 'Admin')}</span>
        </p>
        <Button tone="ghost" onClick={onExit}>
          {tr('بازگشت به برنامه', 'Back to the app')}
        </Button>
      </header>
      <div className="admin-body">
        <Tabs
          value={section}
          onChange={setSection}
          label={tr('بخش‌های پنل', 'Admin sections')}
          idBase="admin"
          tabs={[
            { id: 'overview', label: tr('داشبورد', 'Dashboard') },
            { id: 'prices', label: tr('قیمت‌ها', 'Prices') },
            { id: 'catalog', label: tr('کاتالوگ مواد', 'Catalog') },
            { id: 'recipes', label: tr('کاتالوگ غذا', 'Recipes') },
            { id: 'users', label: tr('کاربرها و مدیرها', 'Users & admins') },
            { id: 'settings', label: tr('تنظیمات', 'Settings') },
            { id: 'system', label: tr('سلامت سیستم', 'System') },
          ]}
        />
        <section className="admin-panel" role="tabpanel" id={`admin-panel-${section}`} aria-labelledby={`admin-tab-${section}`}>
          {section === 'overview' ? <OverviewPanel /> : null}
          {section === 'prices' ? <PricesPanel /> : null}
          {section === 'catalog' ? <CatalogPanel /> : null}
          {section === 'recipes' ? <RecipesPanel /> : null}
          {section === 'users' ? (
            <>
              <AdminsBox selfId={me.data.user_id ?? null} />
              <UsersPanel selfId={me.data.user_id ?? null} />
            </>
          ) : null}
          {section === 'settings' ? <SettingsPanel /> : null}
          {section === 'system' ? <SystemPanel /> : null}
        </section>
      </div>
    </div>
  )
}

/* ---------- dashboard ---------- */

function OverviewPanel() {
  const query = useOverview()
  if (query.isPending) return <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
  if (!query.data) return <Status>{tr('آمار خوانده نشد', "Couldn't load the figures")}</Status>
  const o = query.data
  const groups: { title: string; stats: [string, number][] }[] = [
    {
      title: tr('کاربرها', 'Users'),
      stats: [
        [tr('همهٔ کاربرها', 'All users'), o.users_total],
        [tr('ثبت‌نام امروز', 'Joined today'), o.users_today],
        [tr('ثبت‌نام ۷ روز اخیر', 'Joined in 7 days'), o.users_week],
        [tr('ثبت‌نام ۳۰ روز اخیر', 'Joined in 30 days'), o.users_month],
        [tr('فعال در ۷ روز اخیر', 'Active in 7 days'), o.active_week],
        [tr('با شمارهٔ موبایل', 'With a mobile number'), o.users_with_phone],
      ],
    },
    {
      title: tr('استفاده', 'Usage'),
      stats: [
        [tr('خانوارها', 'Households'), o.households],
        [tr('بچ‌های موجودی', 'Stock batches'), o.stock_batches],
        [tr('خرید در ۳۰ روز', 'Purchases in 30 days'), o.purchases_month],
        [tr('پخت در ۳۰ روز', 'Cooks in 30 days'), o.cooks_month],
        [tr('دستورهای شخصی', 'Personal recipes'), o.custom_recipes],
        [tr('مواد شخصی', 'Personal ingredients'), o.custom_ingredients],
      ],
    },
    {
      title: tr('داده‌های عمومی', 'Shared data'),
      stats: [
        [tr('مواد کاتالوگ', 'Catalog ingredients'), o.shared_ingredients],
        [tr('فروشگاه‌ها', 'Stores'), o.stores],
        [tr('قیمت‌های ثبت‌شده', 'Prices on file'), o.prices],
      ],
    },
  ]
  return (
    <div className="admin-overview">
      {groups.map((group) => (
        <div key={group.title}>
          <h2>{group.title}</h2>
          <div className="admin-stats">
            {group.stats.map(([label, value]) => (
              <div key={label} className="admin-stat">
                <strong>{toman(value)}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ---------- stores and prices ---------- */

const perLabel: Record<string, [string, string]> = {
  kg: ['هر کیلو', 'per kg'],
  l: ['هر لیتر', 'per litre'],
  pcs: ['هر عدد', 'each'],
}

function PricesPanel() {
  const toast = useToast()
  const actions = useAdminActions()
  const stores = useAdminStores()
  const [chosen, setChosen] = useState<number | null>(null)
  const storeId = chosen ?? stores.data?.[0]?.store_id ?? null
  const store = stores.data?.find((row) => row.store_id === storeId)
  const prices = useStorePrices(storeId)
  const [edits, setEdits] = useState<Map<number, string>>(new Map())
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [storeSheet, setStoreSheet] = useState<'add' | 'edit' | null>(null)
  const [removing, setRemoving] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return (prices.data ?? []).filter(
      (row) => !needle || row.name_fa.includes(needle) || (row.name_en ?? '').toLowerCase().includes(needle),
    )
  }, [prices.data, filter])

  function pick(id: number) {
    if (edits.size && !window.confirm(tr('تغییرهای ذخیره‌نشده از بین می‌رود. ادامه بدهم؟', 'Unsaved changes will be lost. Continue?'))) return
    setEdits(new Map())
    setError('')
    setChosen(id)
  }

  function edit(id: number, text: string) {
    const next = new Map(edits)
    next.set(id, text)
    setEdits(next)
  }

  /** The changed lines, or an error naming the first bad one. */
  function changes(source: Map<number, string>, all: PriceRow[]) {
    const lines: { ingredient_id: number; unit_price: string | null }[] = []
    for (const [id, text] of source) {
      const row = all.find((item) => item.ingredient_id === id)
      if (!row) continue
      const value = storedPrice(text, row.unit)
      if (value === undefined) return { error: tr(`قیمت «${row.name_fa}» عدد درستی نیست.`, `The price for “${row.name_fa}” is not a number.`) }
      if (value !== row.unit_price && !(value === null && row.unit_price === null)) lines.push({ ingredient_id: id, unit_price: value })
    }
    return { lines }
  }

  async function save(source: Map<number, string>) {
    if (storeId === null || !prices.data) return
    const result = changes(source, prices.data)
    if (result.error) {
      setError(result.error)
      return
    }
    if (!result.lines?.length) {
      toast.show({ message: tr('تغییری برای ذخیره نیست', 'Nothing to save'), tone: 'info' })
      return
    }
    setError('')
    try {
      const done = await actions.savePrices.mutateAsync({ storeId, prices: result.lines })
      setEdits(new Map())
      toast.show({
        message: tr(`${toman(done.saved)} قیمت ذخیره و ${toman(done.removed)} قیمت حذف شد`, `${done.saved} saved, ${done.removed} removed`),
        tone: 'good',
      })
    } catch (err) {
      setError(failure(err))
    }
  }

  function download() {
    if (!prices.data || !store) return
    const blob = new Blob([pricesCsv(prices.data)], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `prices-${store.store_id}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  async function upload(chosenFile: File) {
    if (!prices.data) return
    const read = readPricesCsv(await chosenFile.text(), prices.data)
    if (read.unknown.length) {
      setError(
        tr(
          `این خط‌ها ماده‌ای از کاتالوگ را نشان نمی‌دهند و نادیده گرفته شدند: ${read.unknown.map(toman).join('، ')}`,
          `These lines match no catalog ingredient and were skipped: ${read.unknown.join(', ')}`,
        ),
      )
    }
    setEdits(new Map([...edits, ...read.prices]))
    toast.show({
      message: tr(`${toman(read.prices.size)} قیمت از فایل خوانده شد؛ بررسی کن و ذخیره بزن.`, `Read ${read.prices.size} prices; check them and save.`),
      tone: 'info',
    })
  }

  return (
    <div className="admin-prices">
      <PriceSyncCard storeId={storeId} storeName={store?.name ?? ''} />
      <div className="admin-toolbar">
        <Select
          label={tr('فروشگاه', 'Store')}
          value={storeId === null ? '' : String(storeId)}
          onChange={(event) => pick(Number(event.target.value))}
          options={(stores.data ?? []).map((row) => ({
            value: String(row.store_id),
            label: `${row.name} (${toman(row.price_count)})`,
          }))}
        />
        <Button tone="ghost" onClick={() => setStoreSheet('add')}>
          {tr('فروشگاه تازه', 'New store')}
        </Button>
        {store ? (
          <>
            <Button tone="ghost" onClick={() => setStoreSheet('edit')}>
              {tr('ویرایش نام', 'Rename')}
            </Button>
            <Button tone="ghost" onClick={() => setRemoving(true)}>
              {tr('حذف فروشگاه', 'Delete store')}
            </Button>
          </>
        ) : null}
      </div>

      {store ? (
        <>
          <div className="admin-toolbar">
            <FloatField label={tr('جستجوی ماده', 'Find an ingredient')} value={filter} onChange={(event) => setFilter(event.target.value)} />
            <Button tone="ghost" onClick={download}>
              {tr('دانلود اکسل (CSV)', 'Download CSV')}
            </Button>
            <Button tone="ghost" onClick={() => file.current?.click()}>
              {tr('بارگذاری CSV', 'Upload CSV')}
            </Button>
            <input
              ref={file}
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={(event) => {
                const chosenFile = event.target.files?.[0]
                event.target.value = ''
                if (chosenFile) void upload(chosenFile)
              }}
            />
          </div>
          <p className="admin-hint">
            {tr(
              'قیمت‌ها به تومان و برای هر کیلو، هر لیتر یا هر عدد هستند. خانهٔ خالی یعنی این فروشگاه آن ماده را ندارد. بعد از ذخیره، همهٔ کاربرها قیمت تازه را می‌بینند.',
              'Prices are in toman, per kilo, litre or piece. An empty field means the store does not sell it. Once saved, every user sees the new price.',
            )}
          </p>
          {error ? <Status>{error}</Status> : null}
          {prices.isPending ? (
            <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{tr('ماده', 'Ingredient')}</th>
                  <th>{tr('دسته', 'Category')}</th>
                  <th>{tr('قیمت (تومان)', 'Price (toman)')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const edited = edits.get(row.ingredient_id)
                  const value = edited ?? shownPrice(row.unit_price, row.unit)
                  return (
                    <tr key={row.ingredient_id} data-changed={edited !== undefined || undefined}>
                      <td>
                        {row.name_fa}
                        {row.name_en ? <small>{row.name_en}</small> : null}
                      </td>
                      <td>{categoryLabel[row.category] ?? row.category}</td>
                      <td>
                        <label className="admin-price">
                          <input
                            inputMode="decimal"
                            value={value}
                            placeholder="—"
                            aria-label={tr(`قیمت ${row.name_fa}`, `Price of ${row.name_en ?? row.name_fa}`)}
                            onChange={(event) => edit(row.ingredient_id, event.target.value)}
                          />
                          <span>{tr(...perLabel[priceUnit(row.unit)])}</span>
                        </label>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          <div className="admin-savebar" data-active={edits.size > 0 || undefined}>
            <span>
              {edits.size
                ? tr(`${toman(edits.size)} قیمت تغییر کرده`, `${edits.size} prices changed`)
                : tr('تغییری نیست', 'No changes')}
            </span>
            <Button tone="ghost" disabled={!edits.size} onClick={() => setEdits(new Map())}>
              {tr('لغو تغییرها', 'Discard')}
            </Button>
            <Button tone="accent" disabled={!edits.size || actions.savePrices.isPending} onClick={() => void save(edits)}>
              {tr('ذخیرهٔ قیمت‌ها', 'Save prices')}
            </Button>
          </div>
        </>
      ) : (
        <p className="admin-hint">{tr('هنوز فروشگاهی نیست. یکی بساز.', 'No stores yet. Add one.')}</p>
      )}

      <StoreSheet
        mode={storeSheet}
        store={storeSheet === 'edit' ? store : undefined}
        onClose={() => setStoreSheet(null)}
        onSaved={(id) => {
          setEdits(new Map())
          setChosen(id)
        }}
      />
      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={tr('حذف فروشگاه', 'Delete store')}
        actions={
          <>
            <Button tone="ghost" onClick={() => setRemoving(false)}>
              {tr('انصراف', 'Cancel')}
            </Button>
            <Button
              tone="ink"
              onClick={() => {
                if (!store) return
                actions.deleteStore.mutate(store.store_id, {
                  onSuccess: () => {
                    setRemoving(false)
                    setChosen(null)
                    setEdits(new Map())
                    toast.show({ message: tr('فروشگاه حذف شد', 'Store deleted'), tone: 'good' })
                  },
                  onError: (err) => toast.show({ message: failure(err), tone: 'warn' }),
                })
              }}
            >
              {tr('حذف', 'Delete')}
            </Button>
          </>
        }
      >
        <p>
          {tr(
            `«${store?.name ?? ''}» و همهٔ قیمت‌هایش حذف می‌شود. خریدهای گذشتهٔ کاربرها می‌مانند، فقط بدون نام فروشگاه.`,
            `“${store?.name ?? ''}” and all its prices will be deleted. Users' past purchases stay, without the store name.`,
          )}
        </p>
      </Dialog>
    </div>
  )
}

/** A server timestamp (UTC) as the day it was on this device, for shamsi(). */
function localDay(iso: string): string {
  const at = new Date(iso)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
}

/** Self-updating prices: what came from where, the daily run, and this store's price-list link. */
function PriceSyncCard({ storeId, storeName }: { storeId: number | null; storeName: string }) {
  const toast = useToast()
  const actions = useAdminActions()
  const query = usePriceSync()
  const status = query.data
  const feed = status?.feeds.find((row) => row.store_id === storeId)
  const [url, setUrl] = useState<string | null>(null)
  const shownUrl = url ?? feed?.url ?? ''
  const last = status?.runs[0]

  async function run() {
    try {
      const result = await actions.runPriceSync.mutateAsync()
      toast.show({
        tone: result.ran ? 'good' : 'info',
        message: result.ran
          ? tr(
              `به‌روز شد: ${toman(String(result.from_purchases))} قیمت از خریدها، ${toman(String(result.from_feeds))} از لینک‌ها`,
              `Updated: ${result.from_purchases} from purchases, ${result.from_feeds} from links`,
            )
          : result.notes[0] ?? tr('اجرا نشد', 'Did not run'),
      })
    } catch (error) {
      toast.show({ message: failure(error), tone: 'warn' })
    }
  }

  async function saveFeed(event: FormEvent) {
    event.preventDefault()
    if (storeId === null) return
    try {
      if (shownUrl.trim() === '') {
        if (feed) await actions.deletePriceFeed.mutateAsync(storeId)
      } else {
        await actions.setPriceFeed.mutateAsync({ storeId, url: shownUrl.trim(), enabled: true })
      }
      setUrl(null)
      toast.show({ message: tr('لینک قیمت ذخیره شد', 'Price link saved'), tone: 'good' })
    } catch (error) {
      toast.show({ message: failure(error), tone: 'warn' })
    }
  }

  return (
    <section className="admin-card admin-sync">
      <h2>{tr('به‌روزرسانی خودکار قیمت‌ها', 'Automatic price updates')}</h2>
      {status ? (
        <>
          <p className="admin-state" data-on={status.stale === 0 || undefined}>
            {status.stale === 0
              ? tr('همهٔ قیمت‌ها تازه‌اند', 'Every price is fresh')
              : tr(
                  `${toman(String(status.stale))} قیمت بیش از ${toman(String(status.stale_days))} روز است عوض نشده`,
                  `${status.stale} prices unchanged for over ${status.stale_days} days`,
                )}
          </p>
          <dl className="admin-facts">
            <dt>{tr('از خرید کاربرها', 'From shoppers’ purchases')}</dt>
            <dd>{toman(String(status.from_purchases))}</dd>
            <dt>{tr('از لینک فهرست قیمت', 'From price-list links')}</dt>
            <dd>{toman(String(status.from_feeds))}</dd>
            <dt>{tr('دستی (پنل)', 'By hand (panel)')}</dt>
            <dd>{toman(String(status.from_admin))}</dd>
            <dt>{tr('آخرین اجرا', 'Last run')}</dt>
            <dd>{last ? shamsi(localDay(last.ran_at)) : tr('هنوز نه', 'Not yet')}</dd>
          </dl>
          {last?.note ? <p className="admin-notes">{last.note}</p> : null}
          <Button tone="ink" onClick={() => void run()} disabled={actions.runPriceSync.isPending}>
            {actions.runPriceSync.isPending ? tr('در حال به‌روزرسانی…', 'Updating…') : tr('همین حالا به‌روز کن', 'Update now')}
          </Button>
          {storeId !== null ? (
            <form className="admin-sync-feed" onSubmit={(event) => void saveFeed(event)}>
              <FloatField
                label={tr(`لینک فهرست قیمت ${storeName}`, `${storeName} price-list link`)}
                value={shownUrl}
                dir="ltr"
                inputMode="url"
                onChange={(event) => setUrl(event.target.value)}
              />
              <Button tone="ghost" type="submit" disabled={actions.setPriceFeed.isPending || actions.deletePriceFeed.isPending}>
                {tr('ذخیرهٔ لینک', 'Save link')}
              </Button>
              {feed?.last_status ? (
                <small className="admin-sync-last">
                  {feed.last_run_at ? shamsi(localDay(feed.last_run_at)) + ' · ' : ''}
                  {feed.last_status.startsWith('ok')
                    ? tr(`${toman(String(feed.last_count))} قیمت خوانده شد`, `${feed.last_count} prices read`) + feed.last_status.slice(2)
                    : feed.last_status}
                </small>
              ) : null}
            </form>
          ) : null}
          <p className="admin-hint">
            {tr(
              'هر ۲۴ ساعت خودکار اجرا می‌شود. قیمت هر فروشگاه از میانهٔ قیمتی که کاربرها در ۴۵ روز اخیر هنگام ثبت خرید وارد کرده‌اند به‌روز می‌شود (یک رسید عجیب قیمت را جابه‌جا نمی‌کند). اگر فروشگاه یا تأمین‌کننده‌ای فهرست قیمت CSV با همان قالب «دریافت CSV» منتشر می‌کند، لینکش را اینجا بگذار تا هر روز خوانده شود.',
              'Runs by itself every 24 hours. Each store price follows the median of what shoppers entered when recording purchases there in the last 45 days (one odd receipt cannot move it). If a store or supplier publishes a CSV price list in the same format as “Download CSV”, put its link here and it is read every day.',
            )}
          </p>
        </>
      ) : query.isError ? (
        <Status>{tr('وضعیت قیمت‌ها خوانده نشد', "Couldn't read the price status")}</Status>
      ) : (
        <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
      )}
    </section>
  )
}

function StoreSheet({
  mode,
  store,
  onClose,
  onSaved,
}: {
  mode: 'add' | 'edit' | null
  store?: { store_id: number; name: string; chain_brand: string | null }
  onClose: () => void
  onSaved: (id: number) => void
}) {
  const actions = useAdminActions()
  const [name, setName] = useState('')
  const [chain, setChain] = useState('')
  const [error, setError] = useState('')
  const [openedFor, setOpenedFor] = useState<string | null>(null)
  const key = mode === null ? null : `${mode}-${store?.store_id ?? 'new'}`
  if (key !== openedFor) {
    setOpenedFor(key)
    setName(mode === 'edit' ? store?.name ?? '' : '')
    setChain(mode === 'edit' ? store?.chain_brand ?? '' : '')
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const body = { name: name.trim(), chain_brand: chain.trim() || null }
    if (!body.name) {
      setError(tr('نام فروشگاه را بنویس.', 'Enter the store name.'))
      return
    }
    try {
      const saved =
        mode === 'edit' && store
          ? await actions.updateStore.mutateAsync({ id: store.store_id, ...body })
          : await actions.addStore.mutateAsync(body)
      onSaved(saved.store_id)
      onClose()
    } catch (err) {
      setError(failure(err))
    }
  }

  return (
    <BottomSheet open={mode !== null} onClose={onClose} title={mode === 'edit' ? tr('ویرایش فروشگاه', 'Edit store') : tr('فروشگاه تازه', 'New store')}>
      <form className="sheet-form" onSubmit={(event) => void submit(event)}>
        <FloatField label={tr('نام فروشگاه', 'Store name')} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />
        <FloatField label={tr('برند یا زنجیره (اختیاری)', 'Chain (optional)')} value={chain} onChange={(event) => setChain(event.target.value)} maxLength={120} />
        {error ? <Status>{error}</Status> : null}
        <Button type="submit" tone="accent" block>
          {tr('ذخیره', 'Save')}
        </Button>
      </form>
    </BottomSheet>
  )
}

/* ---------- the shared catalog ---------- */

function CatalogPanel() {
  const query = useAdminIngredients()
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<AdminIngredient | 'new' | null>(null)
  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return (query.data ?? []).filter(
      (row) => !needle || row.name_fa.includes(needle) || (row.name_en ?? '').toLowerCase().includes(needle),
    )
  }, [query.data, filter])

  return (
    <div className="admin-catalog">
      <div className="admin-toolbar">
        <FloatField label={tr('جستجوی ماده', 'Find an ingredient')} value={filter} onChange={(event) => setFilter(event.target.value)} />
        <Button tone="accent" onClick={() => setEditing('new')}>
          {tr('افزودن ماده', 'Add ingredient')}
        </Button>
      </div>
      <p className="admin-hint">
        {tr(
          `${toman(query.data?.length ?? 0)} مادهٔ عمومی؛ همهٔ کاربرها این‌ها را می‌بینند. برای ویرایش روی هر ردیف بزن.`,
          `${query.data?.length ?? 0} shared ingredients, seen by every user. Click a row to edit it.`,
        )}
      </p>
      {query.isPending ? (
        <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
      ) : (
        <table className="admin-table admin-table-click">
          <thead>
            <tr>
              <th>{tr('نام', 'Name')}</th>
              <th>{tr('دسته', 'Category')}</th>
              <th>{tr('واحد', 'Unit')}</th>
              <th>{tr('ماندگاری', 'Shelf life')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.ingredient_id} tabIndex={0} onClick={() => setEditing(row)} onKeyDown={(event) => event.key === 'Enter' && setEditing(row)}>
                <td>
                  {row.name_fa}
                  {row.name_en ? <small>{row.name_en}</small> : null}
                </td>
                <td>{categoryLabel[row.category] ?? row.category}</td>
                <td>{unitLabel[row.unit] ?? row.unit}</td>
                <td>{row.default_shelf_life_days === null ? '—' : tr(`${toman(row.default_shelf_life_days)} روز`, `${row.default_shelf_life_days} days`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <IngredientSheet item={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

function IngredientSheet({ item, onClose }: { item: AdminIngredient | 'new' | null; onClose: () => void }) {
  const actions = useAdminActions()
  const toast = useToast()
  const [form, setForm] = useState<Record<keyof IngredientInput, string>>(blankIngredient())
  const [error, setError] = useState('')
  const [openedFor, setOpenedFor] = useState<AdminIngredient | 'new' | null>(null)
  if (item !== openedFor) {
    setOpenedFor(item)
    setForm(item && item !== 'new' ? fromIngredient(item) : blankIngredient())
    setError('')
  }
  const set = (key: keyof IngredientInput) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value })

  async function submit(event: FormEvent) {
    event.preventDefault()
    const number = (text: string) => {
      const clean = latinDigits(text)
      return clean === '' ? null : clean
    }
    const shelf = number(form.default_shelf_life_days)
    const body: IngredientInput = {
      name_fa: form.name_fa.trim(),
      name_en: form.name_en.trim() || null,
      category: form.category,
      unit: form.unit,
      calories_per_unit: number(form.calories_per_unit),
      protein_per_unit: number(form.protein_per_unit),
      default_shelf_life_days: shelf === null ? null : Number(shelf),
    }
    if (!body.name_fa) {
      setError(tr('نام فارسی را بنویس.', 'Enter the Persian name.'))
      return
    }
    if (body.default_shelf_life_days !== null && !Number.isInteger(body.default_shelf_life_days)) {
      setError(tr('ماندگاری باید عدد صحیح روز باشد.', 'Shelf life must be a whole number of days.'))
      return
    }
    try {
      if (item && item !== 'new') await actions.updateIngredient.mutateAsync({ id: item.ingredient_id, ...body })
      else await actions.addIngredient.mutateAsync(body)
      toast.show({ message: tr('ذخیره شد', 'Saved'), tone: 'good' })
      onClose()
    } catch (err) {
      setError(failure(err))
    }
  }

  const per = unitLabel[form.unit] ?? form.unit
  return (
    <BottomSheet open={item !== null} onClose={onClose} title={item === 'new' ? tr('مادهٔ تازه', 'New ingredient') : tr('ویرایش ماده', 'Edit ingredient')}>
      <form className="sheet-form" onSubmit={(event) => void submit(event)}>
        <FloatField label={tr('نام فارسی', 'Persian name')} value={form.name_fa} onChange={set('name_fa')} maxLength={120} required />
        <FloatField label={tr('نام انگلیسی (اختیاری)', 'English name (optional)')} value={form.name_en} onChange={set('name_en')} maxLength={120} dir="ltr" />
        <Select
          label={tr('دسته', 'Category')}
          value={form.category}
          onChange={set('category')}
          options={CATEGORIES.map((value) => ({ value, label: categoryLabel[value] ?? value }))}
        />
        <Select
          label={tr('واحد پایه', 'Base unit')}
          value={form.unit}
          onChange={set('unit')}
          options={UNITS.map((value) => ({ value, label: unitLabel[value] ?? value }))}
        />
        <FloatField label={tr(`کالری در هر ${per} (اختیاری)`, `Calories per ${per} (optional)`)} inputMode="decimal" value={form.calories_per_unit} onChange={set('calories_per_unit')} />
        <FloatField label={tr(`پروتئین در هر ${per}، گرم (اختیاری)`, `Protein per ${per}, g (optional)`)} inputMode="decimal" value={form.protein_per_unit} onChange={set('protein_per_unit')} />
        <FloatField label={tr('ماندگاری پیش‌فرض، روز (اختیاری)', 'Default shelf life, days (optional)')} inputMode="numeric" value={form.default_shelf_life_days} onChange={set('default_shelf_life_days')} />
        {item && item !== 'new' && item.unit !== form.unit ? (
          <p className="admin-hint">
            {tr(
              'تغییر واحد، مقدار موجودی و قیمت‌های قبلی را تبدیل نمی‌کند؛ فقط وقتی واحد اشتباه ثبت شده عوضش کن.',
              "Changing the unit doesn't convert existing stock or prices; only change it if it was wrong.",
            )}
          </p>
        ) : null}
        {error ? <Status>{error}</Status> : null}
        <Button type="submit" tone="accent" block>
          {tr('ذخیره', 'Save')}
        </Button>
      </form>
    </BottomSheet>
  )
}

function blankIngredient(): Record<keyof IngredientInput, string> {
  return { name_fa: '', name_en: '', category: 'other', unit: 'g', calories_per_unit: '', protein_per_unit: '', default_shelf_life_days: '' }
}

function fromIngredient(item: AdminIngredient): Record<keyof IngredientInput, string> {
  return {
    name_fa: item.name_fa,
    name_en: item.name_en ?? '',
    category: item.category,
    unit: item.unit,
    calories_per_unit: item.calories_per_unit ?? '',
    protein_per_unit: item.protein_per_unit ?? '',
    default_shelf_life_days: item.default_shelf_life_days === null ? '' : String(item.default_shelf_life_days),
  }
}

/* ---------- accounts ---------- */

const PAGE = 50

function UsersPanel({ selfId }: { selfId: number | null }) {
  const toast = useToast()
  const actions = useAdminActions()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [deleting, setDeleting] = useState<AdminUser | null>(null)
  const query = useAdminUsers(q, limit)
  const rows = query.data?.items ?? []
  const total = query.data?.total ?? 0

  return (
    <div className="admin-users">
      <form
        className="admin-toolbar"
        onSubmit={(event) => {
          event.preventDefault()
          setQ(text.trim())
          setLimit(PAGE)
        }}
      >
        <FloatField label={tr('نام، ایمیل یا موبایل', 'Name, email or mobile')} value={text} onChange={(event) => setText(event.target.value)} />
        <Button type="submit" tone="ghost">
          {tr('جستجو', 'Search')}
        </Button>
      </form>
      <p className="admin-hint">{tr(`${toman(total)} کاربر`, `${total} users`)}</p>
      <table className="admin-table">
        <thead>
          <tr>
            <th>{tr('نام', 'Name')}</th>
            <th>{tr('ایمیل / موبایل', 'Email / mobile')}</th>
            <th>{tr('عضویت', 'Joined')}</th>
            <th>{tr('مدیر', 'Admin')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((user) => {
            const self = user.user_id === selfId
            return (
              <tr key={user.user_id}>
                <td>{user.display_name}</td>
                <td dir="ltr" className="admin-contact">
                  {user.email ?? ''}
                  {user.email && user.phone ? <br /> : null}
                  {user.phone ?? ''}
                </td>
                <td>{user.created_at ? shamsi(user.created_at.slice(0, 10)) : '—'}</td>
                <td>
                  <input
                    type="checkbox"
                    checked={user.is_admin}
                    disabled={self || actions.setAdmin.isPending}
                    aria-label={tr(`مدیر بودن ${user.display_name}`, `${user.display_name} is an admin`)}
                    onChange={(event) =>
                      actions.setAdmin.mutate(
                        { id: user.user_id, isAdmin: event.target.checked },
                        { onError: (err) => toast.show({ message: failure(err), tone: 'warn' }) },
                      )
                    }
                  />
                </td>
                <td>
                  {self ? (
                    <small>{tr('حساب خودت', 'You')}</small>
                  ) : (
                    <Button tone="plain" onClick={() => setDeleting(user)}>
                      {tr('حذف', 'Delete')}
                    </Button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rows.length < total ? (
        <Button tone="ghost" block disabled={query.isFetching} onClick={() => setLimit(limit + PAGE)}>
          {tr('بیشتر', 'More')}
        </Button>
      ) : null}

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={tr('حذف حساب کاربر', 'Delete account')}
        actions={
          <>
            <Button tone="ghost" onClick={() => setDeleting(null)}>
              {tr('انصراف', 'Cancel')}
            </Button>
            <Button
              tone="ink"
              disabled={actions.deleteUser.isPending}
              onClick={() => {
                if (!deleting) return
                actions.deleteUser.mutate(deleting.user_id, {
                  onSuccess: () => {
                    setDeleting(null)
                    toast.show({ message: tr('حساب حذف شد', 'Account deleted'), tone: 'good' })
                  },
                  onError: (err) => toast.show({ message: failure(err), tone: 'warn' }),
                })
              }}
            >
              {tr('حذف همیشگی', 'Delete for good')}
            </Button>
          </>
        }
      >
        <p>
          {tr(
            `حساب «${deleting?.display_name ?? ''}» با همهٔ موجودی، دستورها، خریدها و خانوارهایی که ساخته برای همیشه حذف می‌شود و برگشت ندارد.`,
            `“${deleting?.display_name ?? ''}” and all their stock, recipes, purchases and the households they made will be deleted for good. This can't be undone.`,
          )}
        </p>
      </Dialog>
    </div>
  )
}

/* ---------- shared recipe book ---------- */

function RecipesPanel() {
  const query = useSharedRecipes()
  const ingredients = useAdminIngredients()
  const actions = useAdminActions()
  const toast = useToast()
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [deleting, setDeleting] = useState<SharedRecipe | null>(null)
  const rows = useMemo(() => {
    const needle = filter.trim()
    return (query.data ?? []).filter((row) => !needle || row.title.includes(needle))
  }, [query.data, filter])

  if (editing !== null) {
    return (
      <RecipeEditor
        id={editing === 'new' ? undefined : editing}
        catalog={ingredients.data ?? []}
        onDone={() => setEditing(null)}
        onDelete={editing === 'new' ? undefined : () => setDeleting(query.data?.find((row) => row.recipe_id === editing) ?? null)}
      />
    )
  }

  return (
    <div className="admin-recipes">
      <div className="admin-toolbar">
        <FloatField label={tr('جستجوی غذا', 'Find a dish')} value={filter} onChange={(event) => setFilter(event.target.value)} />
        <Button tone="accent" onClick={() => setEditing('new')}>
          {tr('افزودن غذا', 'Add dish')}
        </Button>
      </div>
      <p className="admin-hint">
        {tr(
          `${toman(query.data?.length ?? 0)} دستور عمومی؛ همهٔ کاربرها این‌ها را در «دستورها» می‌بینند. برای ویرایش روی هر ردیف بزن.`,
          `${query.data?.length ?? 0} shared recipes, shown to every user under Recipes. Click a row to edit it.`,
        )}
      </p>
      {query.isPending ? (
        <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
      ) : (
        <table className="admin-table admin-table-click">
          <thead>
            <tr>
              <th>{tr('غذا', 'Dish')}</th>
              <th>{tr('زمان', 'Time')}</th>
              <th>{tr('سختی', 'Difficulty')}</th>
              <th>{tr('مواد / گام', 'Items / steps')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.recipe_id}
                tabIndex={0}
                onClick={() => setEditing(row.recipe_id)}
                onKeyDown={(event) => event.key === 'Enter' && setEditing(row.recipe_id)}
              >
                <td>
                  {row.title}
                  {row.tags.length ? <small>{row.tags.map((tag) => tagLabel[tag as keyof typeof tagLabel] ?? tag).join('، ')}</small> : null}
                </td>
                <td>{tr(`${toman(row.prep_time_min + row.cook_time_min)} دقیقه`, `${row.prep_time_min + row.cook_time_min} min`)}</td>
                <td>{difficultyLabel[row.difficulty] ?? row.difficulty}</td>
                <td>
                  {toman(row.ingredients)} / {toman(row.steps)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={tr('حذف دستور عمومی', 'Delete shared recipe')}
        actions={
          <>
            <Button tone="ghost" onClick={() => setDeleting(null)}>
              {tr('انصراف', 'Cancel')}
            </Button>
            <Button
              tone="ink"
              disabled={actions.deleteRecipe.isPending}
              onClick={() => {
                if (!deleting) return
                actions.deleteRecipe.mutate(deleting.recipe_id, {
                  onSuccess: () => {
                    setDeleting(null)
                    setEditing(null)
                    toast.show({ message: tr('دستور حذف شد', 'Recipe deleted'), tone: 'good' })
                  },
                  onError: (err) => toast.show({ message: failure(err), tone: 'warn' }),
                })
              }}
            >
              {tr('حذف همیشگی', 'Delete for good')}
            </Button>
          </>
        }
      >
        <p>
          {tr(
            `«${deleting?.title ?? ''}» از دستورهای همهٔ کاربرها برداشته می‌شود؛ از برنامهٔ هفتهٔ کسانی که آن را گذاشته‌اند هم پاک می‌شود. تاریخچهٔ پخت‌ها می‌ماند.`,
            `“${deleting?.title ?? ''}” disappears for every user and from their meal plans. Cooking history stays.`,
          )}
        </p>
      </Dialog>
    </div>
  )
}

function RecipeEditor({
  id,
  catalog,
  onDone,
  onDelete,
}: {
  id?: number
  catalog: AdminIngredient[]
  onDone: () => void
  onDelete?: () => void
}) {
  const recipe = useSharedRecipe(id ?? null)
  const actions = useAdminActions()
  const toast = useToast()
  const initial = id === undefined ? emptyRecipe() : recipe.data ? formOf(recipe.data) : null

  return (
    <div className="admin-recipe-edit">
      <div className="admin-toolbar">
        <Button tone="ghost" onClick={onDone}>
          {tr('بازگشت به فهرست غذاها', 'Back to the dishes')}
        </Button>
        {onDelete ? (
          <Button tone="plain" onClick={onDelete}>
            {tr('حذف این غذا', 'Delete this dish')}
          </Button>
        ) : null}
      </div>
      <h2>{id === undefined ? tr('غذای تازه', 'New dish') : (recipe.data?.title ?? '')}</h2>
      <p className="admin-hint">
        {tr(
          'فقط مواد کاتالوگ عمومی را می‌شود گذاشت. مقدارها برای همان تعداد نفری است که انتخاب می‌کنی؛ برنامه برای نفرات دیگر خودش حساب می‌کند.',
          'Only shared catalog ingredients can be used. Amounts are for the servings you choose; the app scales them.',
        )}
      </p>
      {initial === null ? (
        recipe.isError ? (
          <Status>{tr('دستور خوانده نشد', "Couldn't load the recipe")}</Status>
        ) : (
          <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
        )
      ) : (
        <RecipeForm
          key={id ?? 'new'}
          initial={initial}
          catalog={catalog}
          pending={actions.saveRecipe.isPending}
          submitLabel={id === undefined ? tr('افزودن به دستورهای عمومی', 'Add to shared recipes') : tr('ذخیرهٔ تغییرها', 'Save changes')}
          save={(body) => actions.saveRecipe.mutateAsync({ id, body })}
          onSaved={() => {
            toast.show({ message: tr('دستور ذخیره شد؛ همهٔ کاربرها می‌بینند.', 'Saved; every user sees it now.'), tone: 'good' })
            onDone()
          }}
        />
      )}
    </div>
  )
}

/* ---------- admins ---------- */

function AdminsBox({ selfId }: { selfId: number | null }) {
  const toast = useToast()
  const actions = useAdminActions()
  const admins = useAdminUsers('', 100, true)
  const [adding, setAdding] = useState(false)

  return (
    <div className="admin-admins">
      <div className="admin-admins-head">
        <h2>{tr('مدیرها', 'Admins')}</h2>
        <Button tone="accent" onClick={() => setAdding(true)}>
          {tr('افزودن مدیر', 'Add admin')}
        </Button>
      </div>
      <ul>
        {(admins.data?.items ?? []).map((user) => (
          <li key={user.user_id}>
            <span>
              <strong>{user.display_name}</strong>
              <small dir="ltr">{user.email ?? user.phone ?? ''}</small>
            </span>
            {user.user_id === selfId ? (
              <small>{tr('حساب خودت', 'You')}</small>
            ) : (
              <Button
                tone="plain"
                disabled={actions.setAdmin.isPending}
                onClick={() =>
                  actions.setAdmin.mutate(
                    { id: user.user_id, isAdmin: false },
                    {
                      onSuccess: () => toast.show({ message: tr(`${user.display_name} دیگر مدیر نیست`, `${user.display_name} is no longer an admin`), tone: 'good' }),
                      onError: (err) => toast.show({ message: failure(err), tone: 'warn' }),
                    },
                  )
                }
              >
                {tr('برداشتن دسترسی', 'Remove')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <AddAdminDialog open={adding} selfId={selfId} onClose={() => setAdding(false)} />
    </div>
  )
}

function AddAdminDialog({ open, selfId, onClose }: { open: boolean; selfId: number | null; onClose: () => void }) {
  const toast = useToast()
  const actions = useAdminActions()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const found = useAdminUsers(q, 10, false, q !== '')
  const rows = q === '' ? [] : (found.data?.items ?? [])

  function close() {
    setText('')
    setQ('')
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={tr('افزودن مدیر', 'Add an admin')}
      actions={
        <Button tone="ghost" onClick={close}>
          {tr('بستن', 'Close')}
        </Button>
      }
    >
      <form
        className="admin-find"
        onSubmit={(event) => {
          event.preventDefault()
          setQ(text.trim())
        }}
      >
        <FloatField
          label={tr('شمارهٔ موبایل یا ایمیل', 'Mobile number or email')}
          value={text}
          dir="ltr"
          autoFocus
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" tone="accent" disabled={!text.trim()}>
          {tr('جستجو', 'Search')}
        </Button>
      </form>
      {q !== '' && !found.isFetching && rows.length === 0 ? (
        <p className="admin-hint">{tr('کاربری با این مشخصات پیدا نشد. اول باید در برنامه ثبت‌نام کرده باشد.', 'No account found. They need to sign up in the app first.')}</p>
      ) : null}
      {rows.length ? (
        <ul className="admin-found">
          {rows.map((user) => (
            <li key={user.user_id}>
              <label>
                <input
                  type="checkbox"
                  checked={user.is_admin}
                  disabled={user.user_id === selfId || actions.setAdmin.isPending}
                  onChange={(event) =>
                    actions.setAdmin.mutate(
                      { id: user.user_id, isAdmin: event.target.checked },
                      {
                        onSuccess: (saved) =>
                          toast.show({
                            message: saved.is_admin
                              ? tr(`${saved.display_name} مدیر شد`, `${saved.display_name} is now an admin`)
                              : tr(`${saved.display_name} دیگر مدیر نیست`, `${saved.display_name} is no longer an admin`),
                            tone: 'good',
                          }),
                        onError: (err) => toast.show({ message: failure(err), tone: 'warn' }),
                      },
                    )
                  }
                />
                <span>
                  <strong>{user.display_name}</strong>
                  <small dir="ltr">{[user.email, user.phone].filter(Boolean).join(' · ')}</small>
                </span>
                <em>{user.is_admin ? tr('مدیر', 'Admin') : tr('کاربر عادی', 'User')}</em>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
    </Dialog>
  )
}

/* ---------- settings: assistant, SMS, app release ---------- */

function SettingsPanel() {
  return (
    <div className="admin-settings">
      <AssistantCard />
      <SmsCard />
      <ReleaseCard />
    </div>
  )
}

function AssistantCard() {
  const query = useAssistantSettings()
  const actions = useAdminActions()
  const toast = useToast()
  const [mode, setMode] = useState<AssistantInput['mode']>('rules')
  const [url, setUrl] = useState('')
  const [model, setModel] = useState('')
  const [key, setKey] = useState('')
  const [loadedFrom, setLoadedFrom] = useState<AssistantSettings | undefined>(undefined)
  const [test, setTest] = useState<AssistantTest | null>(null)
  const [error, setError] = useState('')
  const current = query.data
  if (current && current !== loadedFrom) {
    setLoadedFrom(current)
    setMode(current.source === 'env' ? 'env' : current.mode)
    setUrl(current.source === 'panel' ? (current.base_url ?? '') : '')
    setModel(current.source === 'panel' ? (current.model ?? '') : '')
    setKey('')
  }
  const body = (): AssistantInput =>
    mode === 'llm' ? { mode, base_url: url.trim(), model: model.trim(), api_key: key.trim() || null } : { mode }

  return (
    <section className="admin-card">
      <h2>{tr('دستیار آشپزخانه', 'Kitchen assistant')}</h2>
      {current ? (
        <p className="admin-state" data-on={current.mode === 'llm' || undefined}>
          {current.mode === 'llm'
            ? tr(`وصل به مدل زبانی «${current.model ?? ''}»`, `Using the language model “${current.model ?? ''}”`)
            : tr('بدون هوش مصنوعی؛ با کلیدواژه‌ها جواب می‌دهد', 'No AI; answers from keywords')}
          {current.source === 'env' ? tr(' (از تنظیمات سرور)', ' (from the server settings)') : null}
        </p>
      ) : null}
      <div className="admin-choice" role="radiogroup" aria-label={tr('حالت دستیار', 'Assistant mode')}>
        {(
          [
            ['rules', tr('بدون هوش مصنوعی', 'No AI'), tr('جواب‌های آماده با کلیدواژه؛ بدون هزینه', 'Keyword answers; free')],
            ['llm', tr('وصل به مدل زبانی', 'Language model'), tr('هر سرویس سازگار با OpenAI', 'Any OpenAI-compatible service')],
            ['env', tr('طبق تنظیمات سرور', 'Server settings'), tr('همان که در فایل ‎.env‎ سرور است', 'Whatever the server .env says')],
          ] as const
        ).map(([value, label, hint]) => (
          <label key={value}>
            <input type="radio" name="assistant-mode" checked={mode === value} onChange={() => setMode(value)} />
            <span>
              <strong>{label}</strong>
              <small>{hint}</small>
            </span>
          </label>
        ))}
      </div>
      {mode === 'llm' ? (
        <div className="sheet-form">
          <FloatField label={tr('آدرس سرویس (Base URL)', 'Service address (base URL)')} dir="ltr" value={url} placeholder="https://…/v1" onChange={(event) => setUrl(event.target.value)} />
          <FloatField label={tr('نام مدل', 'Model name')} dir="ltr" value={model} placeholder="gpt-4o-mini" onChange={(event) => setModel(event.target.value)} />
          <FloatField
            label={current?.key_set && current.source === 'panel' ? tr(`کلید API (ذخیره‌شده ${current.key_hint ?? ''}؛ خالی = همان)`, `API key (saved ${current.key_hint ?? ''}; blank keeps it)`) : tr('کلید API', 'API key')}
            dir="ltr"
            type="password"
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <p className="admin-hint">
            {tr(
              'سرور در ایران است و به سرویس‌های خارجی مثل OpenAI مستقیم دسترسی ندارد؛ از یک سرویس ایرانی سازگار با OpenAI استفاده کن و قبل از ذخیره «آزمایش اتصال» را بزن. کلید فقط روی سرور می‌ماند و دوباره نمایش داده نمی‌شود.',
              'The server is in Iran and cannot reach OpenAI directly; use an OpenAI-compatible service it can reach and test before saving. The key stays on the server and is never shown again.',
            )}
          </p>
        </div>
      ) : null}
      {test ? (
        <p className="admin-state" data-on={test.ok || undefined} role="status">
          {test.message}
          {test.reply ? ` — «${test.reply}»` : ''} ({tr(`${toman(test.elapsed_ms)} میلی‌ثانیه`, `${test.elapsed_ms} ms`)})
        </p>
      ) : null}
      {error ? <Status>{error}</Status> : null}
      <div className="admin-actions">
        {mode === 'llm' ? (
          <Button
            tone="ghost"
            disabled={actions.testAssistant.isPending}
            onClick={() => {
              setError('')
              setTest(null)
              actions.testAssistant.mutate(body(), { onSuccess: setTest, onError: (err) => setError(failure(err)) })
            }}
          >
            {actions.testAssistant.isPending ? tr('در حال آزمایش…', 'Testing…') : tr('آزمایش اتصال', 'Test connection')}
          </Button>
        ) : null}
        <Button
          tone="accent"
          disabled={actions.saveAssistant.isPending}
          onClick={() => {
            setError('')
            actions.saveAssistant.mutate(body(), {
              onSuccess: () => toast.show({ message: tr('تنظیمات دستیار ذخیره شد', 'Assistant settings saved'), tone: 'good' }),
              onError: (err) => setError(failure(err)),
            })
          }}
        >
          {tr('ذخیره', 'Save')}
        </Button>
      </div>
    </section>
  )
}

function SmsCard() {
  const query = useSystemInfo()
  const info = query.data
  return (
    <section className="admin-card">
      <h2>{tr('پیامک ورود', 'Sign-in SMS')}</h2>
      {info ? (
        <>
          <p className="admin-state" data-on={info.sms_configured || undefined}>
            {info.sms_configured ? tr('فعال؛ کدها با SMS.ir فرستاده می‌شوند', 'On; codes go out through SMS.ir') : tr('خاموش؛ ورود با موبایل کار نمی‌کند', 'Off; mobile sign-in does not work')}
          </p>
          <dl className="admin-facts">
            <dt>{tr('شناسهٔ قالب', 'Template id')}</dt>
            <dd>{info.sms_template_id === null ? '—' : toman(info.sms_template_id)}</dd>
            <dt>{tr('شماره‌هایی که ۲۴ ساعت اخیر کد گرفتند', 'Numbers sent a code in 24 h')}</dt>
            <dd>{toman(info.sms_day)}</dd>
            <dt>{tr('کاربرهای با موبایل', 'Users with a mobile')}</dt>
            <dd>{toman(info.phone_users)}</dd>
          </dl>
          <p className="admin-hint">
            {tr(
              'کلید SMS.ir برای امنیت فقط در فایل ‎.env‎ سرور است و از پنل عوض نمی‌شود. اعتبار پنل پیامک را در سایت SMS.ir ببین.',
              'For safety the SMS.ir key lives only in the server .env and cannot be changed here. Check the credit on the SMS.ir site.',
            )}
          </p>
        </>
      ) : (
        <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
      )}
    </section>
  )
}

function ReleaseCard() {
  const query = useRelease()
  const release = query.data
  return (
    <section className="admin-card">
      <h2>{tr('نسخهٔ اندروید', 'Android release')}</h2>
      {release ? (
        <>
          <dl className="admin-facts">
            <dt>{tr('نسخه', 'Version')}</dt>
            <dd><bdi dir="ltr">
              {release.versionName} ({release.versionCode})
            </bdi></dd>
            <dt>{tr('فایل', 'File')}</dt>
            <dd><bdi dir="ltr">
              <a href={release.apkUrl}>{release.apkUrl.split('/').pop()}</a>
            </bdi></dd>
          </dl>
          {release.notes ? <p className="admin-notes">{release.notes}</p> : null}
          <p className="admin-hint">
            {tr(
              'نسخه‌های ۱.۵.۱ و قدیمی‌تر از همین فایل (app-release.json) از نسخهٔ تازه باخبر می‌شوند. از ۱.۶.۰ برنامه خودش به‌روزرسانی نمی‌کند و نسخهٔ تازه را از مایکت می‌گیرد.',
              'Versions 1.5.1 and older learn about new versions from this file (app-release.json). From 1.6.0 the app no longer updates itself; new versions come from Myket.',
            )}
          </p>
        </>
      ) : query.isError ? (
        <Status>{tr('فایل نسخه خوانده نشد', "Couldn't read the release file")}</Status>
      ) : (
        <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
      )}
    </section>
  )
}

/* ---------- system health ---------- */

function SystemPanel() {
  const query = useSystemInfo()
  const info = query.data
  if (query.isPending) return <p className="admin-wait">{tr('در حال بارگذاری…', 'Loading…')}</p>
  if (!info) return <Status>{tr('وضعیت سیستم خوانده نشد', "Couldn't load the system status")}</Status>
  const size = byteSize(info.db_bytes)
  const sizeUnit = { KB: tr('کیلوبایت', 'KB'), MB: tr('مگابایت', 'MB'), GB: tr('گیگابایت', 'GB') }[size.unit]
  const up = uptimeParts(info.uptime_sec)
  const healthy = info.database === 'ok' || info.database === 'memory'
  return (
    <div className="admin-system">
      <p className="admin-state" data-on={healthy || undefined}>
        {healthy ? tr('همه‌چیز سالم است', 'Everything is healthy') : tr('پایگاه داده جواب نمی‌دهد', 'The database is not answering')}
      </p>
      <div className="admin-stats">
        <div className="admin-stat">
          <strong dir="ltr">{info.version}</strong>
          <span>{tr('نسخهٔ سرور', 'Server version')}</span>
        </div>
        <div className="admin-stat">
          <strong>
            {toman(size.value)} <small>{sizeUnit}</small>
          </strong>
          <span>{tr('حجم پایگاه داده', 'Database size')}</span>
        </div>
        <div className="admin-stat">
          <strong>{toman(info.connections)}</strong>
          <span>{tr('اتصال‌های باز به پایگاه داده', 'Open database connections')}</span>
        </div>
        <div className="admin-stat">
          <strong>
            {up.days ? tr(`${toman(up.days)} روز `, `${up.days}d `) : ''}
            {tr(`${toman(up.hours)} ساعت ${toman(up.minutes)} دقیقه`, `${up.hours}h ${up.minutes}m`)}
          </strong>
          <span>{tr('روشن از آخرین راه‌اندازی', 'Up since the last restart')}</span>
        </div>
      </div>
      <dl className="admin-facts">
        <dt>{tr('محیط', 'Environment')}</dt>
        <dd><bdi dir="ltr">{info.environment}</bdi></dd>
        <dt>{tr('پایگاه داده', 'Database')}</dt>
        <dd><bdi dir="ltr">
          {info.repository === 'postgres' ? `PostgreSQL ${info.postgres ?? ''}` : info.repository}
        </bdi></dd>
        <dt>{tr('آخرین migration', 'Latest migration')}</dt>
        <dd><bdi dir="ltr">{info.migration ?? '—'}</bdi></dd>
        <dt>{tr('دستیار', 'Assistant')}</dt>
        <dd>{info.assistant_mode === 'llm' ? tr('مدل زبانی', 'Language model') : tr('کلیدواژه‌ای', 'Keywords')}</dd>
        <dt>{tr('ساعت سرور', 'Server time')}</dt>
        <dd><bdi dir="ltr">{new Date(info.server_time).toLocaleString('fa-IR')}</bdi></dd>
      </dl>
      <p className="admin-hint">{tr('هر ۳۰ ثانیه تازه می‌شود.', 'Refreshes every 30 seconds.')}</p>
    </div>
  )
}
