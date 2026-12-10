import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchMe, keys } from '../lib/queries'
import {
  pricesCsv,
  priceUnit,
  readPricesCsv,
  shownPrice,
  storedPrice,
  useAdminActions,
  useAdminIngredients,
  useAdminStores,
  useAdminUsers,
  useOverview,
  useStorePrices,
  type AdminIngredient,
  type AdminUser,
  type IngredientInput,
  type PriceRow,
} from '../lib/admin'
import { categoryLabel, toman, unitLabel } from '../lib/format'
import { shamsi } from '../lib/dates'
import { tr } from '../lib/i18n'
import { latinDigits } from '../lib/recipes'
import { Button, FloatField, Status } from '../components/ui'
import { Select, Tabs } from '../components/controls'
import { BottomSheet, Dialog } from '../components/overlays'
import { useToast } from '../components/toast'

type Section = 'overview' | 'prices' | 'catalog' | 'users'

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
            { id: 'users', label: tr('کاربرها', 'Users') },
          ]}
        />
        <section className="admin-panel" role="tabpanel" id={`admin-panel-${section}`} aria-labelledby={`admin-tab-${section}`}>
          {section === 'overview' ? <OverviewPanel /> : null}
          {section === 'prices' ? <PricesPanel /> : null}
          {section === 'catalog' ? <CatalogPanel /> : null}
          {section === 'users' ? <UsersPanel selfId={me.data.user_id ?? null} /> : null}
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
