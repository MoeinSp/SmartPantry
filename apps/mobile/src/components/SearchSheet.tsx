/*
 * Global search: one box that finds recipes, what is in the fridge and
 * catalog ingredients. It searches the cached lists, so it works offline.
 */
import { useMemo, useState } from 'react'
import { useCatalogAll, useRecipes, useStocks } from '../lib/queries'
import { categoryLabel, toman, unitLabel } from '../lib/format'
import type { View } from '../lib/types'
import { BottomSheet } from './overlays'
import { tr } from '../lib/i18n'

const LIMIT = 6

/** Folds Arabic letter forms and spacing so «پنير» finds «پنیر». */
export function fold(text: string): string {
  return text
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ً-ٟ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

type Hit = { key: string; title: string; meta: string; go: View }

export function SearchSheet({
  open,
  onClose,
  onOpen,
}: {
  open: boolean
  onClose: () => void
  onOpen: (view: View) => void
}) {
  const [query, setQuery] = useState('')
  const recipes = useRecipes()
  const stocks = useStocks()
  const catalog = useCatalogAll()
  const needle = fold(query)

  const groups = useMemo(() => {
    if (!needle) return []
    const match = (text: string) => fold(text).includes(needle)
    const recipeHits: Hit[] = (recipes.data ?? [])
      .filter((row) => match(row.title))
      .slice(0, LIMIT)
      .map((row) => ({
        key: `r${row.recipe_id}`,
        title: row.title,
        meta: tr(
          `${toman(String(Math.round(Number(row.match_percentage))))}٪ آماده`,
          `${toman(String(Math.round(Number(row.match_percentage))))}% ready`,
        ),
        go: { name: 'recipe', id: row.recipe_id },
      }))
    const stockHits: Hit[] = (stocks.data ?? [])
      .filter((row) => match(row.name_fa))
      .slice(0, LIMIT)
      .map((row) => ({
        key: `s${row.ingredient_id}`,
        title: row.name_fa,
        meta: `${toman(row.quantity)} ${unitLabel[row.unit] ?? row.unit}`,
        go: { name: 'pantry' },
      }))
    const inFridge = new Set((stocks.data ?? []).map((row) => row.ingredient_id))
    const catalogHits: Hit[] = (catalog.data ?? [])
      .filter((row) => !inFridge.has(row.ingredient_id) && match(row.name_fa))
      .slice(0, LIMIT)
      .map((row) => ({
        key: `c${row.ingredient_id}`,
        title: row.name_fa,
        meta: categoryLabel[row.category] ?? row.category,
        go: { name: 'ingredients' },
      }))
    return [
      { title: tr('دستورها', 'Recipes'), hits: recipeHits },
      { title: tr('در یخچال', 'In the fridge'), hits: stockHits },
      { title: tr('کاتالوگ', 'Catalog'), hits: catalogHits },
    ].filter((group) => group.hits.length > 0)
  }, [needle, recipes.data, stocks.data, catalog.data])

  function close() {
    setQuery('')
    onClose()
  }

  return (
    <BottomSheet open={open} onClose={close} title={tr('جستجو', 'Search')}>
      <div className="search-sheet">
        <label>
          <span className="sr">{tr('جستجو در دستورها و مواد', 'Search recipes and ingredients')}</span>
          <input
            type="search"
            value={query}
            placeholder={tr('دستور، ماده یا قلم یخچال…', 'Recipe, ingredient or fridge item…')}
            enterKeyHint="search"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        {needle && groups.length === 0 ? <p className="quiet">{tr('چیزی پیدا نشد.', 'Nothing found.')}</p> : null}
        {!needle ? <p className="quiet">{tr('نام یک دستور یا ماده را بنویس.', 'Type a recipe or ingredient name.')}</p> : null}

        {groups.map((group) => (
          <section className="search-group" key={group.title} aria-label={group.title}>
            <h3>{group.title}</h3>
            <ul>
              {group.hits.map((hit) => (
                <li key={hit.key}>
                  <button
                    type="button"
                    className="search-hit"
                    onClick={() => {
                      close()
                      onOpen(hit.go)
                    }}
                  >
                    <strong>{hit.title}</strong>
                    <small>{hit.meta}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </BottomSheet>
  )
}
