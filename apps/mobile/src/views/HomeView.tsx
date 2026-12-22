import { relativeFreshness, shapeFor, tintForName, toman, unitLabel, difficultyLabel } from '../lib/format'
import { IconAlert, IconBag, IconChevronLeft, IconFridge, IconLeaf, IconSparkle, IconClock, IconBook, IconSearch, IconCalendar, IconChat } from '../lib/icons'
import { Ring, BlockHead, Meter, Button } from '../components/ui'
import { QueryState } from '../components/QueryState'
import { NoticePrompt } from '../components/NoticePrompt'
import { useLines, useRecipes, useStocks } from '../lib/queries'
import { prefetchRecipe } from '../lib/recipes'
import { expiringSoon, expiryLabel } from '../lib/dates'
import { usePrefs } from '../prefs'
import { tr } from '../lib/i18n'
import type { Stock, View } from '../lib/types'

/** چند قلم اول را روی سه طبقهٔ یخچال می‌چیند. */
function shelves(stocks: Stock[]): Stock[][] {
  const rows: Stock[][] = [[], [], []]
  const busy = stocks.slice(0, 11)
  busy.forEach((stock, index) => {
    rows[index % 3].push(stock)
  })
  return rows
}

function shortcuts(): { label: string; icon: typeof IconFridge; go: View }[] {
  return [
    { label: tr('یخچال', 'Fridge'), icon: IconFridge, go: { name: 'pantry' } },
    { label: tr('دستورها', 'Recipes'), icon: IconBook, go: { name: 'recipes' } },
    { label: tr('خرید', 'Shopping'), icon: IconBag, go: { name: 'shopping' } },
    { label: tr('برنامهٔ هفته', 'Week plan'), icon: IconCalendar, go: { name: 'planner' } },
    { label: tr('دستیار', 'Assistant'), icon: IconChat, go: { name: 'assistant' } },
    { label: tr('کاتالوگ', 'Catalog'), icon: IconSearch, go: { name: 'ingredients' } },
  ]
}

const items = (count: number) => (count === 1 ? 'item' : 'items')

export function HomeView({ who, onOpen }: { who: string; onOpen: (view: View) => void }) {
  const prefs = usePrefs()
  const recipesQuery = useRecipes()
  const stocksQuery = useStocks()
  const linesQuery = useLines()

  const recipes = recipesQuery.data
  const stocks = stocksQuery.data
  const shopping = linesQuery.data
  const ready = recipes !== undefined && stocks !== undefined && shopping !== undefined

  const best = recipes?.[0] ?? null
  const next = recipes?.slice(1, 7) ?? []
  const low = stocks?.filter((stock) => Number(stock.quantity) <= Number(stock.min_threshold)).slice(0, 3) ?? []
  const expiring = expiringSoon(stocks ?? []).slice(0, 4)
  const lines = shopping?.slice(0, 3) ?? []
  const tray = shelves(stocks ?? [])

  return (
    <>
      <section className="greeting">
        <p className="kicker">{tr(`آشپزخانهٔ ${who}`, `${who}'s kitchen`)}</p>
        <h1>
          {tr('سلام، ', 'Hi, ')}
          <em>{who}</em>
        </h1>
        <p className="sub lead">
          {tr(
            'یخچال را نگاه کن؛ چه داری، چه زود تمام می‌شود، و امروز چه می‌شود پخت.',
            "Check the fridge: what you have, what's running out, and what you can cook today.",
          )}
        </p>
      </section>

      <nav className="shortcuts" aria-label={tr('میانبرها', 'Shortcuts')}>
        {shortcuts().filter((item) => prefs.assistantOn || item.go.name !== 'assistant').map((item) => {
          const Glyph = item.icon
          return (
            <button key={item.go.name} type="button" className="shortcut" onClick={() => onOpen(item.go)}>
              <span className="shortcut-mark" aria-hidden="true">
                <Glyph size={18} />
              </span>
              {item.label}
            </button>
          )
        })}
      </nav>

      <QueryState
        queries={[recipesQuery, stocksQuery, linesQuery]}
        rows={3}
        errorBody={tr('خانه را نتوانستیم از سرور بخوانیم.', "We couldn't load your home screen from the server.")}
      />

      {ready ? (
        <>
          <div className="fridge">
            <button
              type="button"
              className="fridge-plate"
              aria-label={tr('رفتن به یخچال', 'Go to the fridge')}
              onClick={() => onOpen({ name: 'pantry' })}
            >
              <span className="fridge-body">
                <span className="fridge-carcass" />
                <span className="fridge-glow" />
                <span className="fridge-shelves">
                  {tray.map((row, index) => (
                    <span className="fridge-shelf" key={index}>
                      {row.map((stock) => {
                        const fill = relativeFreshness(stock.quantity, stock.min_threshold)
                        return (
                          <span
                            className="food"
                            key={stock.ingredient_id}
                            data-shape={shapeFor(stock.name_fa, stock.unit)}
                            data-h={fill > 0.66 ? 'tall' : fill < 0.28 ? 'short' : undefined}
                            style={{ ['--food' as string]: tintForName(stock.name_fa, stock.unit) }}
                          />
                        )
                      })}
                    </span>
                  ))}
                </span>
                <span className="fridge-door">
                  <span className="fridge-handle" />
                </span>
                <span className="fridge-lamp" />
                <span className="fridge-plate-tag">
                  <b>{toman(String(stocks.length))}</b>
                  <small>{tr('قلم', items(stocks.length))}</small>
                </span>
              </span>
            </button>
            <div className="fridge-foot">
              <p className="quiet">
                {stocks.length === 0
                  ? tr('یخچال خالی است — با عکس محصول شروع کن.', 'The fridge is empty — start with a product photo.')
                  : tr('در یخچال باز است — همه‌چیز سر جایش.', 'The fridge door is open — everything in its place.')}
              </p>
              <button type="button" className="text-action" onClick={() => onOpen({ name: 'pantry' })}>
                {tr('فهرست کامل', 'Full list')}
              </button>
            </div>
          </div>

          {prefs.notifyExpiry && stocks.some((stock) => stock.expires_on) ? <NoticePrompt /> : null}

          <div className="bento">
            {best ? (
              <button
                type="button"
                className="b-card tint wide"
                onPointerDown={() => prefetchRecipe(best.recipe_id)}
                onClick={() => onOpen({ name: 'recipe', id: best.recipe_id })}
              >
                <span className="b-label">
                  <IconSparkle size={14} />
                  {tr('امروز چه بپزیم', 'What to cook today')}
                </span>
                <span className="row-line">
                  <span>
                    <strong className="b-title">{best.title}</strong>
                    <span className="sub b-sub">
                      {tr(
                        `${toman(String(best.available_items))} از ${toman(String(best.total_needed))} ماده آماده است`,
                        `${toman(String(best.available_items))} of ${toman(String(best.total_needed))} ingredients ready`,
                      )}
                    </span>
                  </span>
                  <Ring value={best.match_percentage} size="sm" />
                </span>
              </button>
            ) : null}

            <button type="button" className="b-card" onClick={() => onOpen({ name: 'pantry' })}>
              <span className="b-label">
                <IconFridge size={14} />
                {tr('یخچال', 'Fridge')}
              </span>
              <span className="b-value">
                {toman(String(stocks.length))}
                <small>{tr('قلم', items(stocks.length))}</small>
              </span>
            </button>

            <button type="button" className="b-card ink" onClick={() => onOpen({ name: 'shopping' })}>
              <span className="b-label">
                <IconBag size={14} />
                {tr('سبد خرید', 'Shopping basket')}
              </span>
              <span className="b-value">
                {toman(String(shopping.length))}
                <small>{tr('قلم', items(shopping.length))}</small>
              </span>
            </button>
          </div>

          {expiring.length > 0 ? (
            <section className="block">
              <BlockHead title={tr('نزدیک انقضا', 'Expiring soon')} action={tr('یخچال', 'Fridge')} onAction={() => onOpen({ name: 'pantry' })} />
              <ul className="panel expiry-list">
                {expiring.map(({ row, days }) => (
                  <li key={row.ingredient_id} data-past={days < 0 || undefined}>
                    <span>
                      <IconAlert size={13} /> {row.name_fa}
                    </span>
                    <span className="expiry-when">{expiryLabel(days)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {prefs.showLowStock && low.length > 0 ? (
            <section className="block">
              <BlockHead title={tr('زود تمام می‌شود', 'Running low')} action={tr('یخچال', 'Fridge')} onAction={() => onOpen({ name: 'pantry' })} />
              <div className="b-card wide">
                <div className="b-runway">
                  {low.map((stock) => {
                    const fill = relativeFreshness(stock.quantity, stock.min_threshold)
                    return (
                      <div className="low-row" key={stock.ingredient_id}>
                        <b>{stock.name_fa}</b>
                        <em>
                          {toman(stock.quantity)} {unitLabel[stock.unit]}
                        </em>
                        <Meter value={fill * 100} tone="warn" />
                      </div>
                    )
                  })}
                </div>
              </div>
            </section>
          ) : null}

          {next.length > 0 ? (
            <section className="block">
              <BlockHead title={tr('بعدی‌ها', 'Up next')} action={tr('همه', 'All')} onAction={() => onOpen({ name: 'recipes' })} />
              <div className="rail">
                {next.map((recipe) => (
                  <button
                    key={recipe.recipe_id}
                    type="button"
                    className="rail-card"
                    onPointerDown={() => prefetchRecipe(recipe.recipe_id)}
                    onClick={() => onOpen({ name: 'recipe', id: recipe.recipe_id })}
                  >
                    <span className="rail-top">
                      <strong>{recipe.title}</strong>
                      <Ring value={recipe.match_percentage} size="sm" />
                    </span>
                    <span className="rail-foot">
                      <IconClock size={12} />
                      <span className="sub">
                        {toman(String(recipe.cook_time_min))} {tr('دقیقه', 'min')} · {difficultyLabel[recipe.difficulty]}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <section className="block">
            <BlockHead title={tr('لیست خرید', 'Shopping list')} action={tr('سبد', 'Basket')} onAction={() => onOpen({ name: 'shopping' })} />
            {lines.length === 0 ? (
              <p className="quiet">
                {tr('کسری نیست. سبد بعد از پخت خودش پر می‌شود.', 'Nothing missing. The basket fills itself after you cook.')}
              </p>
            ) : (
              <div className="peek-list">
                {lines.map((line) => (
                  <div key={line.ingredient_id}>
                    <span>
                      <IconLeaf size={13} /> {line.name_fa}
                    </span>
                    <span className="peek-qty">
                      {toman(line.qty_needed)} {unitLabel[line.unit]}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <Button tone="ghost" block className="peek-more" onClick={() => onOpen({ name: 'shopping' })}>
              {tr('دیدن سبد', 'View basket')}
              <IconChevronLeft size={15} />
            </Button>
          </section>
        </>
      ) : null}
    </>
  )
}
