import { useEffect, useState } from 'react'
import { readJson } from '../lib/api'
import { relativeFreshness, shapeFor, tintForName, toman, unitLabel, difficultyLabel } from '../lib/format'
import { IconBag, IconChevronLeft, IconFridge, IconLeaf, IconSparkle, IconClock } from '../lib/icons'
import { Ring, BlockHead, LoadingStack, Meter, Button } from '../components/ui'
import { ErrorState } from '../components/controls'
import { usePrefs } from '../prefs'
import type { RecipeSummary, ShoppingLine, Stock, View } from '../lib/types'

type Data = {
  recipes: RecipeSummary[]
  stocks: Stock[]
  lines: ShoppingLine[]
}

/** چند قلم اول را روی سه طبقهٔ یخچال می‌چیند. */
function shelves(stocks: Stock[]): Stock[][] {
  const rows: Stock[][] = [[], [], []]
  const busy = stocks.slice(0, 11)
  busy.forEach((stock, index) => {
    rows[index % 3].push(stock)
  })
  return rows
}

export function HomeView({ who, onOpen }: { who: string; onOpen: (view: View) => void }) {
  const prefs = usePrefs()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([
      readJson<RecipeSummary[]>('/api/recipes'),
      readJson<Stock[]>('/api/pantry/stocks'),
      readJson<ShoppingLine[]>('/api/shopping/lines'),
    ])
      .then(([recipes, stocks, lines]) => {
        if (active) setData({ recipes, stocks, lines })
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [attempt])

  const best = data?.recipes[0] ?? null
  const next = data?.recipes.slice(1, 7) ?? []
  const low =
    data?.stocks
      .filter((stock) => Number(stock.quantity) <= Number(stock.min_threshold))
      .slice(0, 3) ?? []
  const lines = data?.lines.slice(0, 3) ?? []
  const tray = shelves(data?.stocks ?? [])

  return (
    <>
      <section className="greeting">
        <p className="kicker">آشپزخانهٔ {who}</p>
        <h1>
          سلام، <em>{who}</em>
        </h1>
        <p className="sub lead">یخچال را نگاه کن؛ چه داری، چه زود تمام می‌شود، و امروز چه می‌شود پخت.</p>
      </section>

      {failed ? (
        <ErrorState
          body="خانه را نتوانستیم از سرور بخوانیم."
          onRetry={() => {
            setFailed(false)
            setAttempt((n) => n + 1)
          }}
        />
      ) : null}

      {data === null && !failed ? <LoadingStack rows={3} /> : null}

      {data ? (
        <>
          <div className="fridge">
            <button
              type="button"
              className="fridge-plate"
              aria-label="رفتن به یخچال"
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
                  <b>{toman(String(data.stocks.length))}</b>
                  <small>قلم</small>
                </span>
              </span>
            </button>
            <div className="fridge-foot">
              <p className="quiet">در یخچال باز است — همه‌چیز سر جایش.</p>
              <button type="button" className="text-action" onClick={() => onOpen({ name: 'pantry' })}>
                فهرست کامل
              </button>
            </div>
          </div>

          <div className="bento">
            {best ? (
              <button
                type="button"
                className="b-card tint wide"
                onClick={() => onOpen({ name: 'recipe', id: best.recipe_id })}
              >
                <span className="b-label">
                  <IconSparkle size={14} />
                  امروز چه بپزیم
                </span>
                <span className="row-line">
                  <span>
                    <strong style={{ display: 'block', fontSize: 'calc(17px * var(--t))', letterSpacing: '-.03em' }}>
                      {best.title}
                    </strong>
                    <span className="sub" style={{ color: 'inherit', opacity: 0.76 }}>
                      {toman(String(best.available_items))} از {toman(String(best.total_needed))} ماده آماده است
                    </span>
                  </span>
                  <Ring value={best.match_percentage} size="sm" />
                </span>
              </button>
            ) : null}

            <button type="button" className="b-card" onClick={() => onOpen({ name: 'pantry' })}>
              <span className="b-label">
                <IconFridge size={14} />
                یخچال
              </span>
              <span className="b-value">
                {toman(String(data.stocks.length))}
                <small>قلم</small>
              </span>
            </button>

            <button type="button" className="b-card ink" onClick={() => onOpen({ name: 'shopping' })}>
              <span className="b-label">
                <IconBag size={14} />
                سبد خرید
              </span>
              <span className="b-value">
                {toman(String(data.lines.length))}
                <small>قلم</small>
              </span>
            </button>
          </div>

          {prefs.showLowStock && low.length > 0 ? (
            <section className="block">
              <BlockHead title="زود تمام می‌شود" action="یخچال" onAction={() => onOpen({ name: 'pantry' })} />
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
              <BlockHead title="بعدی‌ها" action="همه" onAction={() => onOpen({ name: 'recipes' })} />
              <div className="rail">
                {next.map((recipe) => (
                  <button
                    key={recipe.recipe_id}
                    type="button"
                    className="rail-card"
                    onClick={() => onOpen({ name: 'recipe', id: recipe.recipe_id })}
                  >
                    <span className="rail-top">
                      <strong>{recipe.title}</strong>
                      <Ring value={recipe.match_percentage} size="sm" />
                    </span>
                    <span className="rail-foot">
                      <IconClock size={12} />
                      <span className="sub">
                        {toman(String(recipe.cook_time_min))} دقیقه · {difficultyLabel[recipe.difficulty]}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <section className="block">
            <BlockHead title="لیست خرید" action="سبد" onAction={() => onOpen({ name: 'shopping' })} />
            {lines.length === 0 ? (
              <p className="quiet">کسری نیست. سبد بعد از پخت خودش پر می‌شود.</p>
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
            <Button tone="ghost" block
              style={{ marginTop: 10 }}
              onClick={() => onOpen({ name: 'shopping' })}
            >
              دیدن سبد
              <IconChevronLeft size={15} />
            </Button>
          </section>
        </>
      ) : null}
    </>
  )
}