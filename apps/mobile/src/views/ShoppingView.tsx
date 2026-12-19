/*
 * Phase 6 shopping: several lists, items grouped by category, animated check
 * boxes with Undo, auto-fill from low stock and planned recipes, store
 * comparison, checkout into the pantry with the prices paid, and the budget.
 */
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { readJson, writeJson } from '../lib/api'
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
import { isNative, shareText, tap } from '../lib/native'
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
import { lang, tr } from '../lib/i18n'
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

const kindLabels = (): Record<string, string> => ({ daily: tr('روزانه', 'Daily'), weekly: tr('هفتگی', 'Weekly'), party: tr('مهمانی', 'Party'), custom: tr('دلخواه', 'Custom') })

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
    const result = await run(() => writeJson<FillResult>(`/api/shopping/lists/${listId}/fill`, {}), tr('لیست پر نشد.', 'Could not fill the list.'))
    if (!result) return
    tap('light')
    client.setQueryData(['shopping', 'list', listId], result.detail)
    void refresh()
    toast.show({
      message:
        result.added === 0
          ? tr('چیز تازه‌ای کم نبود.', 'Nothing new was missing.')
          : tr(`${toman(String(result.added))} قلم اضافه شد (${toman(String(result.low_stock))} از کمبود، ${toman(String(result.from_recipes))} از دستورها)`, `Added ${toman(String(result.added))} ${result.added === 1 ? 'item' : 'items'} (${toman(String(result.low_stock))} low stock, ${toman(String(result.from_recipes))} from recipes)`),
      tone: result.added === 0 ? 'info' : 'good',
    })
  }

  async function share() {
    if (listId === null || !active) return
    const result = await run(() => writeJson<ShareResult>(`/api/shopping/lists/${listId}/share`, {}), tr('اشتراک ساخته نشد.', 'Could not create a share link.'))
    if (!result) return
    const link = `${window.location.origin}${result.path}`
    const outcome = await shareText(active.name, `${result.text}\n\n${link}`)
    void refresh()
    if (outcome === 'copied') toast.show({ message: tr('متن و لینک لیست کپی شد.', 'List text and link copied.'), tone: 'good' })
    if (outcome === 'failed') setError(tr('اشتراک‌گذاری انجام نشد.', 'Sharing failed.'))
  }

  async function deleteList() {
    if (!active || active.is_default) return
    const done = await run(() => writeJson(`/api/shopping/lists/${active.list_id}`, {}, 'DELETE'), tr('لیست حذف نشد.', 'Could not delete the list.'))
    if (done === null) return
    setChosen(null)
    void refresh()
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{tr('خرید', 'Shopping')}</h1>
          <p className="sub">
            {active ? tr(`${toman(String(active.open_count))} قلم مانده · ${toman(String(active.checked_count))} در سبد`, `${toman(String(active.open_count))} left · ${toman(String(active.checked_count))} in cart`) : tr('فهرست خرید', 'Shopping list')}
          </p>
        </div>
        <button type="button" className="btn btn-ghost sh-budget-btn" onClick={() => setSheet('budget')}>
          {tr('بودجه', 'Budget')}
        </button>
      </div>

      <QueryState queries={[listsQuery]} rows={4} errorBody={tr("لیست‌های خرید را نتوانستیم بخوانیم.", 'Could not load shopping lists.')} />

      {active ? (
        <>
          <div className="sh-lists" role="tablist" aria-label={tr("لیست‌های خرید", 'Shopping lists')}>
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
            <button type="button" className="sh-new" onClick={() => setSheet('new-list')} aria-label={tr("لیست تازه", 'New list')}>
              <IconPlus size={14} />
            </button>
          </div>

          <div className="sh-actions">
            <button type="button" className="btn btn-accent" onClick={() => setSheet('add')}>
              <IconPlus size={14} /> {tr('افزودن', 'Add')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void fill()}>
              <IconRefresh size={14} /> {tr('پر کن از کمبودها', 'Fill from low stock')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setSheet('plan')}>
              <IconChef size={14} /> {tr('دستور', 'Recipe')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void share()}>
              {tr('اشتراک', 'Share')}
            </button>
            {!active.is_default ? (
              <button type="button" className="btn btn-ghost" onClick={() => void deleteList()} aria-label={tr("حذف لیست", 'Delete list')}>
                <IconTrash size={14} />
              </button>
            ) : null}
          </div>

          {active.plans.length > 0 ? (
            <div className="sh-plans">
              {active.plans.map((plan) => (
                <span key={plan.recipe_id}>
                  <IconChef size={12} /> {plan.title} · {toman(String(plan.servings))} {tr('نفر', Number(plan.servings) === 1 ? 'serving' : 'servings')}
                  <button
                    type="button"
                    aria-label={tr(`برداشتن ${plan.title}`, `Remove ${plan.title}`)}
                    onClick={() =>
                      void run(
                        () => writeJson(`/api/shopping/lists/${active.list_id}/plans/${plan.recipe_id}`, {}, 'DELETE'),
                        tr('دستور برداشته نشد.', 'Could not remove the recipe.'),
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
                <strong>{tr('عکس رسید', 'Receipt photo')}</strong>
                <small>{tr('خریدهای رسید را یکجا به یخچال اضافه می‌کند', 'Adds everything on the receipt to the pantry at once')}</small>
              </span>
            </CaptureButton>
          </div>

          <QueryState queries={[detailQuery]} rows={4} errorBody={tr("اقلام این لیست خوانده نشد.", 'Could not load the items on this list.')} />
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
    return [...byCategory.entries()].sort(([a], [b]) => (categoryLabel[a] ?? a).localeCompare(categoryLabel[b] ?? b, lang()))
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
      onError(tr('تیک ثبت نشد.', 'Could not save the check mark.'))
    }
  }

  async function remove(item: ListItem) {
    patchLocal(item.item_id, null)
    try {
      const removed = await writeJson<ListItem>(`/api/shopping/items/${item.item_id}`, {}, 'DELETE')
      void client.invalidateQueries({ queryKey: ['shopping'] })
      toast.undoable(tr(`«${removed.name_fa}» برداشته شد`, `"${removed.name_fa}" removed`), () => {
        void writeJson(`/api/shopping/lists/${removed.list_id}/items`, {
          ingredient_id: removed.ingredient_id,
          qty: removed.qty_needed,
          note: removed.note,
        }).then(() => client.invalidateQueries({ queryKey: ['shopping'] }))
      })
    } catch {
      void client.invalidateQueries({ queryKey: key })
      onError(tr('قلم برداشته نشد.', 'Could not remove the item.'))
    }
  }

  if (detail.items.length === 0) {
    return (
      <EmptyState
        title={tr("این لیست خالی است", 'This list is empty')}
        body={tr("قلم اضافه کن، یا «پر کن از کمبودها» را بزن تا موجودی کم و دستورهای برنامه‌ریزی‌شده بیایند.", 'Add an item, or tap "Fill from low stock" to bring in low stock and planned recipes.')}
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
                <m.li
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
                        <m.span
                          initial={reduce ? false : { scale: 0.3, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.3, opacity: 0 }}
                        >
                          <IconCheck size={14} />
                        </m.span>
                      ) : null}
                    </AnimatePresence>
                  </button>
                  <span className="sh-name">
                    <strong>{item.name_fa}</strong>
                    <small>
                      {toman(item.qty_needed)} {unitLabel[item.unit] ?? item.unit}
                      {item.is_auto_generated ? tr(' · خودکار', ' · auto') : ''}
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
                      aria-label={tr(`تاریخچهٔ قیمت ${item.name_fa}`, `Price history for ${item.name_fa}`)}
                      onClick={() => onPrice(item.ingredient_id)}
                    >
                      <IconHistory size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="sh-icon"
                    aria-label={tr(`برداشتن ${item.name_fa}`, `Remove ${item.name_fa}`)}
                    onClick={() => void remove(item)}
                  >
                    <IconTrash size={14} />
                  </button>
                </m.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      ))}

      <div className="sh-footer">
        {prefs.showPrices ? (
          <span>
            {tr('برآورد:', 'Estimate:')} <strong>{money(detail.estimated_total)}</strong>
          </span>
        ) : (
          <span />
        )}
        <span className="sh-footer-actions">
          <button type="button" className="btn btn-ghost" onClick={onStores}>
            <IconStore size={14} /> {tr('فروشگاه‌ها', 'Stores')}
          </button>
          <button type="button" className="btn btn-accent" disabled={checked.length === 0} onClick={onCheckout}>
            {tr('ثبت خرید', 'Check out')} {checked.length > 0 ? `(${toman(String(checked.length))})` : ''}
          </button>
        </span>
      </div>
      <p className="shop-note">
        <IconCheck size={12} /> {tr('قلم‌های تیک‌خورده را با «ثبت خرید» به موجودی ببر؛ قیمتی که پرداختی در تاریخچه می‌ماند.', 'Use "Check out" to move checked items into the pantry; the prices you paid stay in the history.')}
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
      setError(reason instanceof Error ? reason.message : tr('لیست ساخته نشد.', 'Could not create the list.'))
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={tr("لیست تازه", 'New list')}>
      <div className="rx-sheet">
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("مثلاً مهمانی جمعه", 'e.g. Friday party')} maxLength={80} />
        <div className="rx-tags">
          {Object.entries(kindLabels()).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>
              {label}
            </button>
          ))}
        </div>
        {error ? <Status>{error}</Status> : null}
        <button type="button" className="btn btn-accent" disabled={!name.trim()} onClick={() => void make()}>
          {tr('بساز', 'Create')}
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
      setError(reason instanceof Error ? reason.message : tr('قلم اضافه نشد.', 'Could not add the item.'))
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={tr(`افزودن به «${list.name}»`, `Add to "${list.name}"`)}>
      <div className="rx-sheet">
        <input className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("جستجوی ماده…", 'Search ingredients…')} autoFocus />
        <NumberStepper label={tr("مقدار", 'Amount')} value={qty} onChange={setQty} min={0.25} step={1} />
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
        {needle && hits.length === 0 ? <p className="sub">{tr('چیزی پیدا نشد.', 'Nothing found.')}</p> : null}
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
      setError(reason instanceof Error ? reason.message : tr('دستور اضافه نشد.', 'Could not add the recipe.'))
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={tr("برنامه‌ریزی دستور", 'Plan a recipe')}>
      <div className="rx-sheet">
        <NumberStepper label={tr("چند نفر", 'Servings')} value={servings} onChange={setServings} min={1} max={50} />
        {error ? <Status>{error}</Status> : null}
        <ul className="sh-hits">
          {(recipes.data ?? [])
            .filter((row) => !planned.has(row.recipe_id))
            .map((row) => (
              <li key={row.recipe_id}>
                <button type="button" onClick={() => void plan(row.recipe_id)}>
                  <strong>{row.title}</strong>
                  <small>{toman(String(Math.round(Number(row.match_percentage))))}{tr('٪ موجود', '% in stock')}</small>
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
    <BottomSheet open={open} onClose={onClose} title={tr("مقایسهٔ فروشگاه‌ها", 'Compare stores')}>
      <QueryState queries={[baskets]} rows={3} errorBody={tr("قیمت فروشگاه‌ها خوانده نشد.", 'Could not load store prices.')} />
      {baskets.data && rows.length === 0 ? (
        <p className="sub">{tr('هیچ فروشگاهی همهٔ قلم‌های باز این لیست را ندارد.', 'No store carries every open item on this list.')}</p>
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
                  {basket.chain_brand ?? tr('فروشگاه', 'Store')} · {toman(String(basket.available_items_count))} {tr('قلم', Number(basket.available_items_count) === 1 ? 'item' : 'items')}
                  {index > 0 && extra > 0 ? tr(` · ${toman(String(extra))} گران‌تر`, ` · ${toman(String(extra))} more`) : index === 0 ? tr(' · ارزان‌ترین', ' · cheapest') : ''}
                </small>
              </span>
              <span className="price-lg">{toman(basket.total_basket_cost)}</span>
              {link ? (
                <a className="sh-icon" href={link} target="_blank" rel="noreferrer" aria-label={tr(`نقشهٔ ${basket.store_name}`, `Map of ${basket.store_name}`)}>
                  <IconPin size={14} />
                </a>
              ) : null}
            </li>
          )
        })}
      </ul>
      <NearbyShops listId={listId} />
    </BottomSheet>
  )
}

type NearbyShop = {
  name: string
  latitude: number
  longitude: number
  straight_m: number
  road_m: number | null
  minutes: number | null
  store_id: number | null
  store_name: string | null
  basket_total: string | null
  basket_priced: number
  basket_needed: number
}

type Spot = { lat: number; lon: number }

function distanceLabel(meters: number): string {
  return meters < 1000
    ? tr(`${toman(String(Math.round(meters / 10) * 10))} متر`, `${Math.round(meters / 10) * 10} m`)
    : tr(`${toman((meters / 1000).toFixed(1))} کیلومتر`, `${(meters / 1000).toFixed(1)} km`)
}

/** Opens directions in a maps app: any installed one on the phone, OpenStreetMap on the web. */
function routeLink(from: Spot, shop: NearbyShop, mode: 'car' | 'foot'): string {
  if (isNative) return `geo:${shop.latitude},${shop.longitude}?q=${shop.latitude},${shop.longitude}(${encodeURIComponent(shop.name)})`
  const engine = mode === 'foot' ? 'fossgis_osrm_foot' : 'fossgis_osrm_car'
  return `https://www.openstreetmap.org/directions?engine=${engine}&route=${from.lat}%2C${from.lon}%3B${shop.latitude}%2C${shop.longitude}`
}

function locate(): Promise<Spot> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error(tr('این دستگاه موقعیت را نمی‌دهد.', 'This device cannot share its location.')))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lon: position.coords.longitude }),
      (error) =>
        reject(
          new Error(
            error.code === error.PERMISSION_DENIED
              ? tr('اجازهٔ موقعیت داده نشد. از تنظیمات گوشی یا مرورگر اجازه بده.', 'Location permission was denied. Allow it in the phone or browser settings.')
              : tr('موقعیت پیدا نشد. GPS را روشن کن و دوباره بزن.', 'Could not find your location. Turn on GPS and try again.'),
          ),
        ),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60 * 1000 },
    )
  })
}

function NearbyShops({ listId }: { listId: number }) {
  const [mode, setMode] = useState<'car' | 'foot'>('car')
  const [spot, setSpot] = useState<Spot | null>(null)
  const [shops, setShops] = useState<NearbyShop[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function find(nextMode = mode) {
    setBusy(true)
    setError('')
    try {
      const here = spot ?? (await locate())
      setSpot(here)
      const query = `lat=${here.lat.toFixed(5)}&lon=${here.lon.toFixed(5)}&mode=${nextMode}`
      setShops(await readJson<NearbyShop[]>(`/api/shopping/nearby?${query}`))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('فروشگاه‌های نزدیک خوانده نشد.', 'Could not load nearby shops.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="sh-nearby" aria-label={tr('فروشگاه‌های نزدیک من', 'Shops near me')} data-list={listId}>
      <div className="sh-nearby-head">
        <strong>{tr('فروشگاه‌های نزدیک من', 'Shops near me')}</strong>
        <span className="sh-nearby-modes" role="group" aria-label={tr('نحوهٔ رفتن', 'Travel mode')}>
          {(['car', 'foot'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value)
                if (shops) void find(value)
              }}
            >
              {value === 'car' ? tr('ماشین', 'Car') : tr('پیاده', 'Walk')}
            </button>
          ))}
        </span>
      </div>
      {shops === null ? (
        <>
          <p className="sub">
            {tr(
              'سوپرمارکت‌های تا ۳ کیلومتری، با فاصله و زمان رسیدن از راه‌ها. موقعیتت فقط برای همین جستجو فرستاده می‌شود و ذخیره نمی‌شود.',
              'Supermarkets within 3 km, with road distance and time. Your location is sent only for this search and is not stored.',
            )}
          </p>
          <button type="button" className="btn btn-ink btn-block" disabled={busy} onClick={() => void find()}>
            <IconPin size={15} /> {busy ? tr('در حال پیدا کردن…', 'Finding…') : tr('پیدا کردن با موقعیت من', 'Find with my location')}
          </button>
        </>
      ) : null}
      {error ? <p className="sh-nearby-error" role="alert">{error}</p> : null}
      {shops !== null && shops.length === 0 ? (
        <p className="sub">{tr('در ۳ کیلومتری سوپرمارکتی روی نقشه ثبت نشده.', 'No supermarket is on the map within 3 km.')}</p>
      ) : null}
      {shops && shops.length > 0 ? (
        <ul className="sh-stores sh-nearby-list">
          {shops.map((shop) => (
            <li key={`${shop.name}-${shop.latitude}`}>
              <span className="sh-store-name">
                <strong>{shop.name}</strong>
                <small>
                  {shop.road_m != null
                    ? `${distanceLabel(shop.road_m)} · ${tr(`${toman(String(shop.minutes ?? 1))} دقیقه`, `${shop.minutes ?? 1} min`)} ${mode === 'car' ? tr('با ماشین', 'by car') : tr('پیاده', 'on foot')}`
                    : tr(`${distanceLabel(shop.straight_m)} مستقیم`, `${distanceLabel(shop.straight_m)} straight`)}
                  {shop.basket_total
                    ? tr(
                        ` · لیست: ${toman(shop.basket_total)}${shop.basket_priced < shop.basket_needed ? ` (${toman(String(shop.basket_priced))} از ${toman(String(shop.basket_needed))} قلم)` : ''}`,
                        ` · list: ${toman(shop.basket_total)}${shop.basket_priced < shop.basket_needed ? ` (${shop.basket_priced} of ${shop.basket_needed} items)` : ''}`,
                      )
                    : ''}
                </small>
              </span>
              {spot ? (
                <a
                  className="sh-route"
                  href={routeLink(spot, shop, mode)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={tr(`مسیریابی تا ${shop.name}`, `Directions to ${shop.name}`)}
                >
                  <IconPin size={13} /> {tr('مسیر', 'Route')}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {shops ? (
        <p className="sh-nearby-credit">
          {tr('داده‌های نقشه از', 'Map data ©')}{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
        </p>
      ) : null}
    </section>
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
      toast.show({ message: tr(`خرید ثبت شد · ${money(purchase.total)}`, `Purchase saved · ${money(purchase.total)}`), tone: 'good' })
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : tr('خرید ثبت نشد.', 'Could not save the purchase.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open onClose={onClose} title={tr("ثبت خرید", 'Check out')}>
      <div className="rx-sheet">
        {(baskets.data ?? []).length > 0 ? (
          <div className="rx-tags" aria-label={tr("فروشگاه", 'Store')}>
            <button type="button" aria-pressed={storeId === null} onClick={() => setStoreId(null)}>
              {tr('بدون فروشگاه', 'No store')}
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
                <span>{tr('مقدار (', 'Amount (')}{unitLabel[row.item.unit] ?? row.item.unit})</span>
                <input className="field" inputMode="decimal" value={row.qty} onChange={(e) => update(index, { qty: e.target.value })} />
              </label>
              <label>
                <span>{tr('قیمت واحد', 'Unit price')}</span>
                <input
                  className="field"
                  inputMode="numeric"
                  value={row.price}
                  placeholder={tr("تومان", 'Toman')}
                  onChange={(e) => update(index, { price: e.target.value })}
                />
              </label>
              <label className="sh-toggle">
                <input type="checkbox" checked={row.toPantry} onChange={(e) => update(index, { toPantry: e.target.checked })} />
                <span>{tr('به موجودی', 'To pantry')}</span>
              </label>
              {row.toPantry ? (
                <label>
                  <span>{tr('انقضا', 'Expires')}</span>
                  <input className="field" type="date" value={row.expires} onChange={(e) => update(index, { expires: e.target.value })} />
                </label>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="sh-total">
          {tr('جمع:', 'Total:')} <strong>{money(Math.round(total))}</strong>
        </p>
        {error ? <Status>{error}</Status> : null}
        <button type="button" className="btn btn-accent" disabled={busy || rows.length === 0} onClick={() => void submit()}>
          {busy ? tr('در حال ثبت', 'Saving') : tr('ثبت و انتقال به موجودی', 'Save and move to pantry')}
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
      setError(reason instanceof Error ? reason.message : tr('بودجه ذخیره نشد.', 'Could not save the budget.'))
    }
  }

  const data = budget.data
  return (
    <BottomSheet open={open} onClose={onClose} title={tr("بودجه و هزینه", 'Budget and spending')}>
      <QueryState queries={[budget, spending]} rows={3} errorBody={tr("بودجه خوانده نشد.", 'Could not load the budget.')} />
      {data ? (
        <div className="rx-sheet">
          <div className="sh-budget">
            <span>{tr('ماه', 'Month')} {data.month.replace('-', '/')}</span>
            <strong>{money(data.spent)} {tr('خرج شده', 'spent')}</strong>
            {data.monthly_amount ? (
              <>
                <div className="sh-meter" aria-label={tr(`${data.percent_used ?? 0}٪ از بودجه`, `${data.percent_used ?? 0}% of budget`)}>
                  <span
                    className={(data.percent_used ?? 0) >= 100 ? 'over' : ''}
                    style={{ width: `${Math.min(100, data.percent_used ?? 0)}%` }}
                  />
                </div>
                <small>
                  {tr('از', 'of')} {toman(data.monthly_amount)} · {data.remaining ? tr(`${toman(data.remaining)} مانده`, `${toman(data.remaining)} left`) : ''}
                </small>
              </>
            ) : (
              <small>{tr('هنوز بودجه‌ای تعیین نکرده‌ای.', 'You have not set a budget yet.')}</small>
            )}
          </div>
          <div className="sh-inline">
            <input
              className="field"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={tr("بودجهٔ ماهانه (تومان)", 'Monthly budget (toman)')}
            />
            <button type="button" className="btn btn-accent" onClick={() => void save()}>
              {tr('ذخیره', 'Save')}
            </button>
          </div>
          {error ? <Status>{error}</Status> : null}
          {data.by_category.length > 0 ? (
            <>
              <BlockHead title={tr("این ماه بر اساس دسته", 'This month by category')} />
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
      <BlockHead title={tr("شش ماه اخیر", 'Last six months')} />
      <div className="sh-bars" role="list">
        {months.map((row) => (
          <div key={row.month} role="listitem" aria-label={tr(`${row.month}: ${row.total} تومان`, `${row.month}: ${row.total} toman`)}>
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
    <BottomSheet open={ingredientId !== null} onClose={onClose} title={data ? tr(`قیمت ${data.name_fa}`, `Price of ${data.name_fa}`) : tr('تاریخچهٔ قیمت', 'Price history')}>
      <QueryState queries={[history]} rows={3} errorBody={tr("تاریخچهٔ قیمت خوانده نشد.", 'Could not load price history.')} />
      {data ? (
        <div className="rx-sheet">
          {points.length > 0 ? (
            <>
              <svg className="sh-chart" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
                <path d={path} />
              </svg>
              <p className="sub">
                {tr('آخرین:', 'Latest:')} {toman(data.latest ?? '0')} {tr('· میانگین:', '· Average:')} {toman(data.average ?? '0')}
                {data.change_pct ? tr(` · تغییر ${toman(data.change_pct)}٪`, ` · change ${toman(data.change_pct)}%`) : ''}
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
            <p className="sub">{tr('هنوز خریدی با قیمت ثبت نشده.', 'No purchases with prices yet.')}</p>
          )}
          {data.store_prices.length > 0 ? (
            <>
              <BlockHead title={tr("قیمت فروشگاه‌ها", 'Store prices')} />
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
