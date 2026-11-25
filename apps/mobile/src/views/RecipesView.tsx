import { useEffect, useState } from 'react'
import { readJson } from '../lib/api'
import { difficultyLabel, toman } from '../lib/format'
import { IconClock, IconFlame } from '../lib/icons'
import { LoadingStack, Ring, Segment } from '../components/ui'
import { ErrorState } from '../components/controls'
import type { RecipeSummary, View } from '../lib/types'

function ready(recipe: RecipeSummary): boolean {
  return recipe.total_needed > 0 && recipe.available_items === recipe.total_needed
}

function meta(recipe: RecipeSummary): string {
  return `${difficultyLabel[recipe.difficulty] ?? recipe.difficulty} · ${toman(String(recipe.cook_time_min))} دقیقه · ${toman(String(recipe.available_items))} از ${toman(String(recipe.total_needed))}`
}

type Filter = 'all' | 'quick' | 'ready'

export function RecipesView({ onOpen }: { onOpen: (view: View) => void }) {
  const [recipes, setRecipes] = useState<RecipeSummary[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  useEffect(() => {
    let active = true
    readJson<RecipeSummary[]>('/api/recipes')
      .then((rows) => {
        if (active) setRecipes(rows)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [attempt])

  const needle = query.trim()
  const visible = (recipes ?? []).filter((recipe) => {
    if (filter === 'quick' && recipe.cook_time_min > 20) return false
    if (filter === 'ready' && !ready(recipe)) return false
    return needle.length === 0 || recipe.title.includes(needle)
  })
  const featured = needle.length === 0 ? visible[0] : undefined
  const rest = featured ? visible.slice(1) : visible
  const readyCount = recipes?.filter(ready).length ?? 0
  const featureLabel = filter === 'ready' ? 'آمادهٔ پخت' : filter === 'quick' ? 'سریع‌ترین' : 'پیشنهاد امروز'

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>دستورها</h1>
          <p className="sub">
            {recipes
              ? `${toman(String(recipes.length))} دستور · ${toman(String(readyCount))} با مواد فعلی کامل`
              : 'آشپزی با آنچه داری'}
          </p>
        </div>
      </div>

      {failed ? (
        <ErrorState
          body="دستورها را نتوانستیم بخوانیم."
          onRetry={() => {
            setFailed(false)
            setAttempt((n) => n + 1)
          }}
        />
      ) : null}
      {recipes === null && !failed ? <LoadingStack rows={4} /> : null}

      {recipes ? (
        <>
          <Segment<Filter>
            value={filter}
            label="فیلتر دستورها"
            className="trio"
            onChange={setFilter}
            options={[
              { id: 'all', label: 'همه' },
              { id: 'quick', label: 'تا ۲۰ دقیقه' },
              { id: 'ready', label: 'پوشش کامل' },
            ]}
          />

          <label className="search" style={{ marginTop: 'var(--gap)' }}>
            <span className="sr">جستجو</span>
            <input value={query} placeholder="جستجوی دستور" onChange={(event) => setQuery(event.target.value)} />
          </label>

          {visible.length === 0 ? <p className="quiet">دستوری با این شرط نیست.</p> : null}

          {featured ? (
            <button
              type="button"
              className="recipe-feature"
              onClick={() => onOpen({ name: 'recipe', id: featured.recipe_id })}
            >
              <span className="rf-plate">
                <span className="rf-top">
                  <span className="rf-kicker">{featureLabel}</span>
                  <Ring value={featured.match_percentage} size="sm" />
                </span>
                <h2>{featured.title}</h2>
                <span className="rf-foot">
                  <span className="rf-chip">
                    <IconClock size={11} /> {toman(String(featured.cook_time_min))} دقیقه
                  </span>
                  <span className="rf-chip">
                    <IconFlame size={11} /> {difficultyLabel[featured.difficulty] ?? featured.difficulty}
                  </span>
                  <span className="rf-chip">
                    {toman(String(featured.available_items))} از {toman(String(featured.total_needed))}
                  </span>
                </span>
              </span>
            </button>
          ) : null}

          <ul className="recipe-list">
            {rest.map((recipe) => (
              <li key={recipe.recipe_id}>
                <button type="button" className="recipe-row" onClick={() => onOpen({ name: 'recipe', id: recipe.recipe_id })}>
                  <Ring value={recipe.match_percentage} size="sm" />
                  <span className="rr-text">
                    <strong>{recipe.title}</strong>
                    <small>{meta(recipe)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  )
}