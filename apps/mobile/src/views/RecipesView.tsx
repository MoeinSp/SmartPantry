import { useState } from 'react'
import { difficultyLabel, toman } from '../lib/format'
import { IconClock, IconFlame, IconHeart, IconPlus, IconSliders, IconSparkle, IconStar } from '../lib/icons'
import { Button, Ring, Segment, Toggle } from '../components/ui'
import { Badge, Chip, IconButton } from '../components/controls'
import { BottomSheet } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import {
  activeFilters,
  TAGS,
  tagLabel,
  useFilteredRecipes,
  useSuggestions,
  type RecipeFilter,
  type RecipeSummary,
  type Suggestion,
  type Tag,
} from '../lib/recipes'
import type { View } from '../lib/types'

function meta(recipe: RecipeSummary): string {
  const total = recipe.prep_time_min + recipe.cook_time_min
  return `${difficultyLabel[recipe.difficulty] ?? recipe.difficulty} · ${toman(total)} دقیقه · ${toman(recipe.available_items)} از ${toman(recipe.total_needed)}`
}

type Time = 'any' | '20' | '45' | '90'
type Level = 'any' | 'easy' | 'medium' | 'hard'

export function RecipesView({ onOpen }: { onOpen: (view: View) => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<RecipeFilter>({})
  const [sheet, setSheet] = useState(false)

  const full: RecipeFilter = { ...filter, q: query.trim() || undefined }
  const recipesQuery = useFilteredRecipes(full)
  const suggestionsQuery = useSuggestions(5)
  const recipes = recipesQuery.data ?? null
  const suggestions = suggestionsQuery.data ?? []
  const filtering = activeFilters(filter) > 0 || query.trim().length > 0
  const featured: Suggestion | undefined = filtering ? undefined : suggestions[0]

  const patch = (next: Partial<RecipeFilter>) => setFilter((current) => ({ ...current, ...next }))
  const toggleTag = (tag: Tag) => {
    const tags = filter.tags ?? []
    patch({ tags: tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag] })
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>دستورها</h1>
          <p className="sub">
            {recipes ? `${toman(recipes.length)} دستور${filtering ? ' با این فیلترها' : ''}` : 'آشپزی با آنچه داری'}
          </p>
        </div>
        <IconButton icon={IconPlus} label="دستور تازه" tone="accent" onClick={() => onOpen({ name: 'recipe-edit' })} />
      </div>

      <div className="rx-search">
        <label className="search">
          <span className="sr">جستجو</span>
          <input value={query} placeholder="جستجوی دستور" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <span className="rx-filter-btn">
          <IconButton icon={IconSliders} label="فیلترها" onClick={() => setSheet(true)} />
          <Badge count={activeFilters(filter)} label="فیلترهای فعال" />
        </span>
      </div>

      <div className="rx-quick" role="group" aria-label="فیلترهای سریع">
        <button type="button" aria-pressed={!!filter.only_available} onClick={() => patch({ only_available: !filter.only_available || undefined })}>
          با مواد فعلی
        </button>
        <button type="button" aria-pressed={!!filter.favorites} onClick={() => patch({ favorites: !filter.favorites || undefined })}>
          <IconHeart size={12} /> علاقهمندی
        </button>
        <button type="button" aria-pressed={!!filter.mine} onClick={() => patch({ mine: !filter.mine || undefined })}>
          دستورهای من
        </button>
        <button
          type="button"
          aria-pressed={filter.max_total_time_min === 20}
          onClick={() => patch({ max_total_time_min: filter.max_total_time_min === 20 ? undefined : 20 })}
        >
          <IconClock size={12} /> تا ۲۰ دقیقه
        </button>
      </div>

      <QueryState queries={[recipesQuery]} rows={4} errorBody="دستورها را نتوانستیم بخوانیم." />

      {featured ? (
        <button type="button" className="recipe-feature" onClick={() => onOpen({ name: 'recipe', id: featured.recipe_id })}>
          <span className="rf-plate">
            <span className="rf-top">
              <span className="rf-kicker">
                <IconSparkle size={11} /> پیشنهاد امروز
              </span>
              <Ring value={featured.match_percentage} size="sm" />
            </span>
            <h2>{featured.title}</h2>
            {featured.reasons.length > 0 ? <span className="rf-why">{featured.reasons.join(' · ')}</span> : null}
            <span className="rf-foot">
              <span className="rf-chip">
                <IconClock size={11} /> {toman(featured.prep_time_min + featured.cook_time_min)} دقیقه
              </span>
              <span className="rf-chip">
                <IconFlame size={11} /> {difficultyLabel[featured.difficulty] ?? featured.difficulty}
              </span>
              <span className="rf-chip">
                {toman(featured.available_items)} از {toman(featured.total_needed)}
              </span>
            </span>
          </span>
        </button>
      ) : null}

      {!filtering && suggestions.length > 1 ? (
        <div className="rx-rail" aria-label="پیشنهادهای دیگر">
          {suggestions.slice(1).map((item) => (
            <button key={item.recipe_id} type="button" className="rx-tile" onClick={() => onOpen({ name: 'recipe', id: item.recipe_id })}>
              <Ring value={item.match_percentage} size="sm" />
              <strong>{item.title}</strong>
              <small>{item.reasons[0] ?? meta(item)}</small>
            </button>
          ))}
        </div>
      ) : null}

      {recipes && recipes.length === 0 ? <p className="quiet">دستوری با این شرط نیست.</p> : null}

      {recipes ? (
        <ul className="recipe-list">
          {recipes.map((recipe) => (
            <li key={recipe.recipe_id}>
              <button type="button" className="recipe-row" onClick={() => onOpen({ name: 'recipe', id: recipe.recipe_id })}>
                <Ring value={recipe.match_percentage} size="sm" />
                <span className="rr-text">
                  <strong>
                    {recipe.title}
                    {recipe.is_favorite ? <IconHeart size={12} className="rx-fav" /> : null}
                  </strong>
                  <small>{meta(recipe)}</small>
                </span>
                <span className="rr-side">
                  {recipe.rating ? (
                    <span className="rx-rating">
                      <IconStar size={11} /> {toman(recipe.rating)}
                    </span>
                  ) : null}
                  {recipe.expiring_items > 0 ? <Chip tone="warn">{toman(recipe.expiring_items)} رو به انقضا</Chip> : null}
                  {recipe.is_custom ? <Chip tone="ghost">من</Chip> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="فیلتر دستورها">
        <div className="rx-sheet">
          <span className="rx-label">زمان کل</span>
          <Segment<Time>
            value={filter.max_total_time_min === undefined ? 'any' : (String(filter.max_total_time_min) as Time)}
            label="زمان کل"
            onChange={(value) => patch({ max_total_time_min: value === 'any' ? undefined : Number(value) })}
            options={[
              { id: 'any', label: 'مهم نیست' },
              { id: '20', label: '۲۰ دقیقه' },
              { id: '45', label: '۴۵ دقیقه' },
              { id: '90', label: '۹۰ دقیقه' },
            ]}
          />
          <span className="rx-label">سختی</span>
          <Segment<Level>
            value={filter.difficulty ?? 'any'}
            label="سختی"
            onChange={(value) => patch({ difficulty: value === 'any' ? undefined : value })}
            options={[
              { id: 'any', label: 'همه' },
              { id: 'easy', label: 'آسان' },
              { id: 'medium', label: 'متوسط' },
              { id: 'hard', label: 'سخت' },
            ]}
          />
          <span className="rx-label">برچسبها</span>
          <div className="rx-tags" role="group" aria-label="برچسبها">
            {TAGS.map((tag) => (
              <button key={tag} type="button" aria-pressed={filter.tags?.includes(tag) ?? false} onClick={() => toggleTag(tag)}>
                {tagLabel[tag]}
              </button>
            ))}
          </div>
          <Toggle
            on={!!filter.only_available}
            label="فقط با مواد فعلی"
            hint="دستورهایی که همهٔ مواد لازمشان در یخچال است"
            onChange={(on) => patch({ only_available: on || undefined })}
          />
          <Toggle on={!!filter.favorites} label="علاقهمندیها" hint="فقط دستورهایی که نشان کردهای" onChange={(on) => patch({ favorites: on || undefined })} />
          <Toggle on={!!filter.mine} label="دستورهای من" hint="فقط دستورهایی که خودت نوشتهای" onChange={(on) => patch({ mine: on || undefined })} />
          <div className="rx-sheet-actions">
            <Button tone="ghost" onClick={() => setFilter({})}>
              پاک کردن
            </Button>
            <Button tone="accent" onClick={() => setSheet(false)}>
              نمایش {recipes ? toman(recipes.length) : ''} دستور
            </Button>
          </div>
        </div>
      </BottomSheet>
    </>
  )
}
