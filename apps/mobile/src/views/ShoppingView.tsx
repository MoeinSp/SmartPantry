/*
 * Phase 6 shopping: several lists, items grouped by category, animated check
 * boxes with Undo, auto-fill from low stock and planned recipes, store
 * comparison, checkout into the pantry with the prices paid, and the budget.
 */
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { writeJson } from '../lib/api'
import {
  invalidateKitchen,
  useBudget,
  useCatalogAll,
  useListBaskets,
  useListDetail,
  useLists,
  usePriceHistory,
  useRecipes,
  useSpending,
} from '../lib/queries'
import { shareText, tap } from '../lib/native'
import { categoryLabel, money, toman, unitLabel } from '../lib/format'
import {
  IconCheck,
  IconChef,
  IconClose,
  IconHistory,
  IconPin,
  IconPlus,
  IconReceipt,
  IconRefresh,
  IconStore,
  IconTrash,
} from '../lib/icons'
import { CaptureButton } from '../components/CaptureButton'
import { BlockHead, Status } from '../components/ui'
import { EmptyState, NumberStepper } from '../components/controls'
import { BottomSheet } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import { fold } from '../components/SearchSheet'
import { useToast } from '../components/toast'
import { loadPrefs, usePrefs } from '../prefs'
import type {
  Basket,
  Budget,
  FillResult,
  ListDetail,
  ListItem,
  Purchase,
  ShareResult,
  ShoppingList,
  SpendingMonth,
  View,
} from '../lib/types'

const KIND_LABEL: Record<string, string> = { daily: 'روزانه', weekly: 'هفتگی', party: 'مهمانی', custom: 'دلخواه' }

type Sheet = null | 'new-list' | 'add' | 'plan' | 'checkout' | 'budget' | 'stores' | { price: number }

export function ShoppingView({ onOpen }: { onOpen: (view: View) => void }) {
  const listsQuery = useLists()
  const lists = listsQuery.data ?? []
  const [chosen, setChosen] = useState<number | null>(null)
  const active = lists.find((row) => row.list_id === chosen) ?? lists.find((row) => row.is_default) ?? lists[0]
  const listId = active?.list_id ?? null
  const detailQuery = useListDetail(listId)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [error, setError] = useState('')
  const client = useQueryClient()
  const toast = useToast()

  const refresh = () => invalidateKitchen(client)

  async function run<T>(work: () => Promise<T>, failure: string): Promise<T | null> {
    setError('')
    try {
      return await work()
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : failure)
      return null
    }
  }

  async function fill() {
    if (listId === null) return
    const result = await run(() => writeJson<FillResult>(`/api/shopping/lists/${listId}/fill`, {}), 'لیست پر نشد.')
    if (!result) return
    tap('light')
    client.setQueryData(['shopping', 'list', listId], result.detail)
    void refresh()
    toast.show({
      message:
        result.added === 0
          ? 'چیز تازهای کم نبود.'
          : `${toman(String(result.added))} قلم اضافه شد (${toman(String(result.low_stock))} از کمبود، ${toman(String(result.from_recipes))} از دستورها)`,
      tone: result.added === 0 ? 'info' : 'good',
    })
  }

  async function share() {
    if (listId === null || !active) return
    const result = await run(() => writeJson<ShareResult>(`/api/shopping/lists/${listId}/share`, {}), 'اشتراک ساخته نشد.')
    if (!result) return
    const link = `${window.location.origin}${result.path}`
    const outcome = await shareText(active.name, `${result.text}\n\n${link}`)
    void refresh()
    if (outcome === 'copied') toast.show({ message: 'متن و لینک لیست کپی شد.', tone: 'good' })
    if (outcome === 'failed') setError('اشتراکگذاری انجام نشد.')
  }

  async function deleteList() {
    if (!active || active.is_default) return
    const done = await run(() => writeJson(`/api/shopping/lists/${active.list_id}`, {}, 'DELETE'), 'لیست حذف نشد.')
    if (done === null) return
    setChosen(null)
    void refresh()
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>خرید</h1>
          <p className="sub">
            {active ? `${toman(String(active.open_count))} قلم مانده · ${toman(String(active.checked_count))} در سبد` : 'فهرست خرید'}
          </p>
        </div>
        <button type="button" className="btn btn-ghost sh-budget-btn" onClick={() => setSheet('budget')}>
          بودجه
        </button>
      </div>

      <QueryState queries={[listsQuery]} rows={4} errorBody="لیستهای خرید را نتوانستیم بخوانیم." />

      {active ? (
        <>
          <div className="sh-lists" role="tablist" aria-label="لیستهای خرید">
            {lists.map((row) => (
              <button
                key={row.list_id}
                type="button"
                role="tab"
                aria-selected={row.list_id === active.list_id}
                onClick={() => setChosen(row.list_id)}
              >
                {row.name}
                {row.open_count > 0 ? <em>{toman(String(row.open_count))}</em> : null}
              </button>
            ))}
            <button type="button" className="sh-new" onClick={() => setSheet('new-list')} aria-label="لیست تازه">
              <IconPlus size={14} />
            </button>
          </div>

          <div className="sh-actions">
            <button type="button" className="btn btn-accent" onClick={() => setSheet('add')}>
              <IconPlus size={14} /> افزودن
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void fill()}>
              <IconRefresh size={14} /> پر کن از کمبودها
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setSheet('plan')}>
              <IconChef size={14} /> دستور
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void share()}>
              اشتراک
            </button>
            {!active.is_default ? (
              <button type="button" className="btn btn-ghost" onClick={() => void deleteList()} aria-label="حذف لیست">
                <IconTrash size={14} />
              </button>
            ) : null}
          </div>

          {active.plans.length > 0 ? (
            <div className="sh-plans">
              {active.plans.map((plan) => (
                <span key={plan.recipe_id}>
                  <IconChef size={12} /> {plan.title} · {toman(String(plan.servings))} نفر
                  <button
                    type="button"
                    aria-label={`برداشتن ${plan.title}`}
                    onClick={() =>
                      void run(
                        () => writeJson(`/api/shopping/lists/${active.list_id}/plans/${plan.recipe_id}`, {}, 'DELETE'),
                        'دستور برداشته نشد.',
                      ).then(refresh)
                    }
                  >
                    <IconClose size={11} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {error ? <Status>{error}</Status> : null}

          <div className="receipt-banner">
            <CaptureButton purpose="receipt" className="capture out" onOpen={onOpen}>
              <span className="mark" aria-hidden="true">
                <IconReceipt size={16} />
              </span>
              <span>
                <strong>عکس رسید</strong>
                <small>خریدهای رسید را یکجا به یخچال اضافه میکند</small>
              </span>
            </CaptureButton>
          </div>

          <QueryState queries={[detailQuery]} rows={4} errorBody="اقلام این لیست خوانده نشد." />
          {detailQuery.data ? (
            <ListBody
              detail={detailQuery.data}
              onError={setError}
              onPrice={(ingredientId) => setSheet({ price: ingredientId })}
              onCheckout={() => setSheet('checkout')}
              onStores={() => setSheet('stores')}
            />
          ) : null}
        </>
      ) : null}

      <NewListSheet open={sheet === 'new-list'} onClose={() => setSheet(null)} onMade={(id) => setChosen(id)} />
      {active ? (
        <>
          <AddItemSheet open={sheet === 'add'} onClose={() => setSheet(null)} list={active} />
          <PlanSheet open={sheet === 'plan'} onClose={() => setSheet(null)} list={active} />
          <StoresSheet open={sheet === 'stores'} onClose={() => setSheet(null)} listId={active.list_id} />
          {sheet === 'checkout' && detailQuery.data ? (
            <CheckoutSheet onClose={() => setSheet(null)} detail={detailQuery.data} />
          ) : null}
        </>
      ) : null}
      <BudgetSheet open={sheet === 'budget'} onClose={() => setSheet(null)} />
      <PriceSheet
        ingredientId={typeof sheet === 'object' && sheet !== null ? sheet.price : null}
        onClose={() => setSheet(null)}
      />
    </>
  )
}

// ---- the list ------------------------------------------------------------------

function ListBody({
  detail,
  onError,
  onPrice,
  onCheckout,
  onStores,
}: {
  detail: ListDetail
  onError: (message: string) => void
  onPrice: (ingredientId: number) => void
  onCheckout: () => void
  onStores: () => void
}) {
  const client = useQueryClient()
  const toast = useToast()
  const prefs = usePrefs()
  const reduce = useReducedMotion()
  const key = ['shopping', 'list', detail.list.list_id]

  const groups = useMemo(() => {
    const byCategory = new Map<string, ListItem[]>()
    for (const item of detail.items) {
      const rows = byCategory.get(item.category) ?? []
      rows.push(item)
      byCategory.set(item.category, rows)
    }
    return [...byCategory.entries()].sort(([a], [b]) => (categoryLabel[a] ?? a).localeCompare(categoryLabel[b] ?? b, 'fa'))
  }, [detail.items])

  const checked = detail.items.filter((item) => item.checked)

  function patchLocal(itemId: number, change: Partial<ListItem> | null) {
    client.setQueryData<ListDetail>(key, (old) =>
      old
        ? {
            ...old,
            items:
              change === null
                ? old.items.filter((row) => row.item_id !== itemId)
                : old.items.map((row) => (row.item_id === itemId ? { ...row, ...change } : row)),
          }
        : old,
    )
  }

  async function toggle(item: ListItem, next: boolean) {
    patchLocal(item.item_id, { checked: next })
    tap('light')
    try {
      await writeJson(`/api/shopping/items/${item.item_id}`, { checked: next }, 'PATCH')
      void client.invalidateQueries({ queryKey: ['shopping'] })
    } catch {
      patchLocal(item.item_id, { checked: !next })
      onError('تیک ثبت نشد.')
    }
  }

  async function remove(item: ListItem) {
    patchLocal(item.item_id, null)
    try {
      const removed = await writeJson<ListItem>(`/api/shopping/items/${item.item_id}`, {}, 'DELETE')
      void client.invalidateQueries({ queryKey: ['shopping'] })
      toast.undoable(`«${removed.name_fa}» برداشته شد`, () => {
        void writeJson(`/api/shopping/lists/${removed.list_id}/items`, {
          ingredient_id: removed.ingredient_id,
          qty: removed.qty_needed,
          note: removed.note,
        }).then(() => client.invalidateQueries({ queryKey: ['shopping'] }))
      })
    } catch {
      void client.invalidateQueries({ queryKey: key })
      onError('قلم برداشته نشد.')
    }
  }

  if (detail.items.length === 0) {
    return (
      <EmptyState
        title="این لیست خالی است"
        body="قلم اضافه کن، یا «پر کن از کمبودها» را بزن تا موجودی کم و دستورهای برنامهریزیشده بیایند."
      />
    )
  }

  return (
    <>
      {groups.map(([category, items]) => (
        <section className="sh-group" key={category}>
          <h2>{categoryLabel[category] ?? category}</h2>
          <ul className="receipt">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <motion.li
                  layout={!reduce}
                  key={item.item_id}
                  className={`receipt-line sh-item${item.checked ? ' done' : ''}`}
                  initial={reduce ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.checked}
                    aria-label={item.name_fa}
                    className="sh-check"
                    onClick={() => void toggle(item, !item.checked)}
                  >
                    <AnimatePresence>
                      {item.checked ? (
                        <motion.span
                          initial={reduce ? false : { scale: 0.3, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.3, opacity: 0 }}
                        >
                          <IconCheck size={14} />
                        </motion.span>
                      ) : null}
                    </AnimatePresence>
                  </button>
                  <span className="sh-name">
                    <strong>{item.name_fa}</strong>
                    <small>
                      {toman(item.qty_needed)} {unitLabel[item.unit] ?? item.unit}
                      {item.is_auto_generated ? ' · خودکار' : ''}
                      {item.note ? ` · ${item.note}` : ''}
                    </small>
                  </span>
                  {prefs.showPrices && item.last_price ? (
                    <button type="button" className="sh-price" onClick={() => onPrice(item.ingredient_id)}>
                      {toman(item.last_price)}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="sh-icon"
                      aria-label={`تاریخچهٔ قیمت ${item.name_fa}`}
                      onClick={() => onPrice(item.ingredient_id)}
                    >
                      <IconHistory size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="sh-icon"
                    aria-label={`برداشتن ${item.name_fa}`}
                    onClick={() => void remove(item)}
                  >
                    <IconTrash size={14} />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      ))}

      <div className="sh-footer">
        {prefs.showPrices ? (
          <span>
            برآورد: <strong>{money(detail.estimated_total)}</strong>
          </span>
        ) : (
          <span />
        )}
        <span className="sh-footer-actions">
          <button type="button" className="btn btn-ghost" onClick={onStores}>
            <IconStore size={14} /> فروشگاهها
          </button>
          <button type="button" className="btn btn-accent" disabled={checked.length === 0} onClick={onCheckout}>
            ثبت خرید {checked.length > 0 ? `(${toman(String(checked.length))})` : ''}
          </button>
        </span>
      </div>
      <p className="shop-note">
        <IconCheck size={12} /> قلمهای تیکخورده را با «ثبت خرید» به موجودی ببر؛ قیمتی که پرداختی در تاریخچه میماند.
      </p>
    </>
  )
}

// ---- sheets --------------------------------------------------------------------

function NewListSheet({ open, onClose, onMade }: { open: boolean; onClose: () => void; onMade: (id: number) => void }) {
  const client = useQueryClient()
  const [name, setName] = useState('')
  const [kind, setKind] = useState('weekly')
  const [error, setError] = useState('')

  async function make() {
    setError('')
    try {
      const made = await writeJson<ShoppingList>('/api/shopping/lists', { name: name.trim(), kind })
      await client.invalidateQueries({ queryKey: ['shopping', 'lists'] })
      onMade(made.list_id)
      setName('')
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'لیست ساخته نشد.')
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="لیست تازه">
      <div className="rx-sheet">
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً مهمانی جمعه" maxLength={80} />
        <div className="rx-tags">
          {Object.entries(KIND_LABEL).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>
              {label}
            </button>
          ))}
        </div>
        {error ? <Status>{error}</Status> : null}
        <button type="button" className="btn btn-accent" disabled={!name.trim()} onClick={() => void make()}>
          بساز
        </button>
      </div>
    </BottomSheet>
  )
}

function AddItemSheet({ open, onClose, list }: { open: boolean; onClose: () => void; list: ShoppingList }) {
  const client = useQueryClient()
  const catalog = useCatalogAll()
  const [query, setQuery] = useState('')
  const [qty, setQty] = useState(1)
  const [error, setError] = useState('')
  const needle = fold(query)
  const hits = useMemo(
    () => (needle ? (catalog.data ?? []).filter((row) => fold(row.name_fa).includes(needle)).slice(0, 8) : []),
    [catalog.data, needle],
  )

  async function add(ingredientId: number) {
    setError('')
    try {
      await writeJson(`/api/shopping/lists/${list.list_id}/items`, { ingredient_id: ingredientId, qty: String(qty) })
      tap('light')
      await client.invalidateQueries({ queryKey: ['shopping'] })
      setQuery('')
      setQty(1)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'قلم اضافه نشد.')
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={`افزودن به «${list.name}»`}>
      <div className="rx-sheet">
        <input className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جستجوی ماده…" autoFocus />
        <NumberStepper label="مقدار" value={qty} onChange={setQty} min={0.25} step={1} />
        {error ? <Status>{error}</Status> : null}
        <ul className="sh-hits">
          {hits.map((row) => (
            <li key={row.ingredient_id}>
              <button type="button" onClick={() => void add(row.ingredient_id)}>
                <strong>{row.name_fa}</strong>
                <small>
                  {categoryLabel[row.category] ?? row.category} · {unitLabel[row.unit] ?? row.unit}
                </small>
                <IconPlus size={14} />
              </button>
            </li>
          ))}
        </ul>
        {needle && hits.length === 0 ? <p className="sub">چیزی پیدا نشد.</p> : null}
      </div>
    </BottomSheet>
  )
}

function PlanSheet({ open, onClose, list }: { open: boolean; onClose: () => void; list: ShoppingList }) {
  const client = useQueryClient()
  const recipes = useRecipes()
  const [servings, setServings] = useState(() => loadPrefs().defaultServings)
  const [error, setError] = useState('')
  const planned = new Set(list.plans.map((plan) => plan.recipe_id))

  async function plan(recipeId: number) {
    setError('')
    try {
      await writeJson(`/api/shopping/lists/${list.list_id}/plans`, { recipe_id: recipeId, servings })
      await writeJson(`/api/shopping/lists/${list.list_id}/fill`, {})
      await client.invalidateQueries({ queryKey: ['shopping'] })
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'دستور اضافه نشد.')
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="برنامهریزی دستور">
      <div className="rx-sheet">
        <NumberStepper label="چند نفر" value={servings} onChange={setServings} min={1} max={50} />
        {error ? <Status>{error}</Status> : null}
        <ul className="sh-hits">
          {(recipes.data ?? [])
            .filter((row) => !planned.has(row.recipe_id))
            .map((row) => (
              <li key={row.recipe_id}>
                <button type="button" onClick={() => void plan(row.recipe_id)}>
                  <strong>{row.title}</strong>
                  <small>{toman(String(Math.round(Number(row.match_percentage))))}٪ موجود</small>
                  <IconPlus size={14} />
                </button>
              </li>
            ))}
        </ul>
      </div>
    </BottomSheet>
  )
}

function mapLink(basket: Basket): string | null {
  if (basket.latitude == null || basket.longitude == null) return null
  return `https://www.openstreetmap.org/?mlat=${basket.latitude}&mlon=${basket.longitude}#map=17/${basket.latitude}/${basket.longitude}`
}

function StoresSheet({ open, onClose, listId }: { open: boolean; onClose: () => void; listId: number }) {
  const baskets = useListBaskets(open ? listId : null)
  const rows = baskets.data ?? []
  const best = rows[0]
  return (
    <BottomSheet open={open} onClose={onClose} title="مقایسهٔ فروشگاهها">
      <QueryState queries={[baskets]} rows={3} errorBody="قیمت فروشگاهها خوانده نشد." />
      {baskets.data && rows.length === 0 ? (
        <p className="sub">هیچ فروشگاهی همهٔ قلمهای باز این لیست را ندارد.</p>
      ) : null}
      <ul className="sh-stores">
        {rows.map((basket, index) => {
          const link = mapLink(basket)
          const extra = best ? Number(basket.total_basket_cost) - Number(best.total_basket_cost) : 0
          return (
            <li key={basket.store_id} className={index === 0 ? 'best' : ''}>
              <span className="rank">{toman(String(index + 1))}</span>
              <span className="sh-store-name">
                <strong>{basket.store_name}</strong>
                <small>
                  {basket.chain_brand ?? 'فروشگاه'} · {toman(String(basket.available_items_count))} قلم
                  {index > 0 && extra > 0 ? ` · ${toman(String(extra))} گرانتر` : index === 0 ? ' · ارزانترین' : ''}
                </small>
              </span>
              <span className="price-lg">{toman(basket.total_basket_cost)}</span>
              {link ? (
                <a className="sh-icon" href={link} target="_blank" rel="noreferrer" aria-label={`نقشهٔ ${basket.store_name}`}>
                  <IconPin size={14} />
                </a>
              ) : null}
            </li>
          )
        })}
      </ul>
    </BottomSheet>
  )
}

type CheckoutRow = { item: ListItem; qty: string; price: string; toPantry: boolean; expires: string }

function CheckoutSheet({ onClose, detail }: { onClose: () => void; detail: ListDetail }) {
  const client = useQueryClient()
  const toast = useToast()
  const baskets = useListBaskets(detail.list.list_id)
  const [storeId, setStoreId] = useState<number | null>(null)
  const [rows, setRows] = useState<CheckoutRow[]>(() =>
    detail.items
      .filter((item) => item.checked)
      .map((item) => ({
        item,
        qty: item.qty_needed,
        price: item.last_price ?? '',
        toPantry: true,
        expires: item.suggested_expires_on ?? '',
      })),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const total = rows.reduce((sum, row) => sum + (Number(row.price) || 0) * (Number(row.qty) || 0), 0)
  const update = (index: number, change: Partial<CheckoutRow>) =>
    setRows((old) => old.map((row, i) => (i === index ? { ...row, ...change } : row)))

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const purchase = await writeJson<Purchase>('/api/shopping/purchases', {
        list_id: detail.list.list_id,
        store_id: storeId,
        items: rows.map((row) => ({
          ingredient_id: row.item.ingredient_id,
          item_id: row.item.item_id,
          qty: row.qty,
          unit_price: row.price.trim() || null,
          to_pantry: row.toPantry,
          expires_on: row.toPantry && row.expires ? row.expires : null,
        })),
      })
      tap('success')
      await invalidateKitchen(client)
      toast.show({ message: `خرید ثبت شد · ${money(purchase.total)}`, tone: 'good' })
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'خرید ثبت نشد.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open onClose={onClose} title="ثبت خرید">
      <div className="rx-sheet">
        {(baskets.data ?? []).length > 0 ? (
          <div className="rx-tags" aria-label="فروشگاه">
            <button type="button" aria-pressed={storeId === null} onClick={() => setStoreId(null)}>
              بدون فروشگاه
            </button>
            {(baskets.data ?? []).map((basket) => (
              <button
                key={basket.store_id}
                type="button"
                aria-pressed={storeId === basket.store_id}
                onClick={() => setStoreId(basket.store_id)}
              >
                {basket.store_name}
              </button>
            ))}
          </div>
        ) : null}
        <ul className="sh-checkout">
          {rows.map((row, index) => (
            <li key={row.item.item_id}>
              <strong>{row.item.name_fa}</strong>
              <label>
                <span>مقدار ({unitLabel[row.item.unit] ?? row.item.unit})</span>
                <input className="field" inputMode="decimal" value={row.qty} onChange={(e) => update(index, { qty: e.target.value })} />
              </label>
              <label>
                <span>قیمت واحد</span>
                <input
                  className="field"
                  inputMode="numeric"
                  value={row.price}
                  placeholder="تومان"
                  onChange={(e) => update(index, { price: e.target.value })}
                />
              </label>
              <label className="sh-toggle">
                <input type="checkbox" checked={row.toPantry} onChange={(e) => update(index, { toPantry: e.target.checked })} />
                <span>به موجودی</span>
              </label>
              {row.toPantry ? (
                <label>
                  <span>انقضا</span>
                  <input className="field" type="date" value={row.expires} onChange={(e) => update(index, { expires: e.target.value })} />
                </label>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="sh-total">
          جمع: <strong>{money(Math.round(total))}</strong>
        </p>
        {error ? <Status>{error}</Status> : null}
        <button type="button" className="btn btn-accent" disabled={busy || rows.length === 0} onClick={() => void submit()}>
          {busy ? 'در حال ثبت' : 'ثبت و انتقال به موجودی'}
        </button>
      </div>
    </BottomSheet>
  )
}

function BudgetSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const client = useQueryClient()
  const budget = useBudget()
  const spending = useSpending()
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')

  async function save() {
    setError('')
    try {
      const next = await writeJson<Budget>('/api/shopping/budget', { monthly_amount: amount.trim() || null }, 'PUT')
      client.setQueryData(['shopping', 'budget'], next)
      setAmount('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'بودجه ذخیره نشد.')
    }
  }

  const data = budget.data
  return (
    <BottomSheet open={open} onClose={onClose} title="بودجه و هزینه">
      <QueryState queries={[budget, spending]} rows={3} errorBody="بودجه خوانده نشد." />
      {data ? (
        <div className="rx-sheet">
          <div className="sh-budget">
            <span>ماه {data.month.replace('-', '/')}</span>
            <strong>{money(data.spent)} خرج شده</strong>
            {data.monthly_amount ? (
              <>
                <div className="sh-meter" aria-label={`${data.percent_used ?? 0}٪ از بودجه`}>
                  <span
                    className={(data.percent_used ?? 0) >= 100 ? 'over' : ''}
                    style={{ width: `${Math.min(100, data.percent_used ?? 0)}%` }}
                  />
                </div>
                <small>
                  از {toman(data.monthly_amount)} · {data.remaining ? `${toman(data.remaining)} مانده` : ''}
                </small>
              </>
            ) : (
              <small>هنوز بودجهای تعیین نکردهای.</small>
            )}
          </div>
          <div className="sh-inline">
            <input
              className="field"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="بودجهٔ ماهانه (تومان)"
            />
            <button type="button" className="btn btn-accent" onClick={() => void save()}>
              ذخیره
            </button>
          </div>
          {error ? <Status>{error}</Status> : null}
          {data.by_category.length > 0 ? (
            <>
              <BlockHead title="این ماه بر اساس دسته" />
              <ul className="sh-cats">
                {data.by_category.map((row) => (
                  <li key={row.category}>
                    <span>{categoryLabel[row.category] ?? row.category}</span>
                    <strong>{toman(row.amount)}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {spending.data ? <SpendingBars months={spending.data} /> : null}
        </div>
      ) : null}
    </BottomSheet>
  )
}

function SpendingBars({ months }: { months: SpendingMonth[] }) {
  const top = Math.max(1, ...months.map((row) => Number(row.total)))
  return (
    <>
      <BlockHead title="شش ماه اخیر" />
      <div className="sh-bars" role="list">
        {months.map((row) => (
          <div key={row.month} role="listitem" aria-label={`${row.month}: ${row.total} تومان`}>
            <span style={{ height: `${Math.max(3, (Number(row.total) / top) * 100)}%` }} />
            <small>{toman(row.month.slice(5))}</small>
          </div>
        ))}
      </div>
    </>
  )
}

function PriceSheet({ ingredientId, onClose }: { ingredientId: number | null; onClose: () => void }) {
  const history = usePriceHistory(ingredientId)
  const data = history.data
  const points = data?.points ?? []
  const values = points.map((point) => Number(point.unit_price))
  const low = Math.min(...values)
  const high = Math.max(...values)
  const path = values
    .map((value, index) => {
      const x = values.length === 1 ? 50 : (index / (values.length - 1)) * 100
      const y = high === low ? 20 : 36 - ((value - low) / (high - low)) * 32
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <BottomSheet open={ingredientId !== null} onClose={onClose} title={data ? `قیمت ${data.name_fa}` : 'تاریخچهٔ قیمت'}>
      <QueryState queries={[history]} rows={3} errorBody="تاریخچهٔ قیمت خوانده نشد." />
      {data ? (
        <div className="rx-sheet">
          {points.length > 0 ? (
            <>
              <svg className="sh-chart" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
                <path d={path} />
              </svg>
              <p className="sub">
                آخرین: {toman(data.latest ?? '0')} · میانگین: {toman(data.average ?? '0')}
                {data.change_pct ? ` · تغییر ${toman(data.change_pct)}٪` : ''}
              </p>
              <ul className="sh-cats">
                {[...points].reverse().map((point, index) => (
                  <li key={`${point.purchased_on}-${index}`}>
                    <span>
                      {point.purchased_on} {point.store_name ? `· ${point.store_name}` : ''}
                    </span>
                    <strong>{toman(point.unit_price)}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="sub">هنوز خریدی با قیمت ثبت نشده.</p>
          )}
          {data.store_prices.length > 0 ? (
            <>
              <BlockHead title="قیمت فروشگاهها" />
              <ul className="sh-cats">
                {data.store_prices.map((quote) => (
                  <li key={quote.store_id}>
                    <span>{quote.store_name}</span>
                    <strong>{toman(quote.unit_price)}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </BottomSheet>
  )
}
