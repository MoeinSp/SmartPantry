import { useState } from 'react'
import { difficultyLabel, localDigits, toman } from '../lib/format'
import { IconClock, IconFlame, IconHeart, IconPlus, IconSliders, IconSparkle, IconStar } from '../lib/icons'
import { Button, Ring, Segment, Toggle } from '../components/ui'
import { Badge, Chip, IconButton } from '../components/controls'
import { BottomSheet } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import { tr } from '../lib/i18n'
import {
  activeFilters,
  prefetchRecipe,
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
  const level = difficultyLabel[recipe.difficulty] ?? recipe.difficulty
  return tr(
    `${level} · ${toman(total)} دقیقه · ${toman(recipe.available_items)} از ${toman(recipe.total_needed)}`,
    `${level} · ${toman(total)} min · ${toman(recipe.available_items)} of ${toman(recipe.total_needed)}`,
  )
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
          <h1>{tr('دستورها', 'Recipes')}</h1>
          <p className="sub">
            {recipes
              ? tr(
                  `${toman(recipes.length)} دستور${filtering ? ' با این فیلترها' : ''}`,
                  `${toman(recipes.length)} ${recipes.length === 1 ? 'recipe' : 'recipes'}${filtering ? ' with these filters' : ''}`,
                )
              : tr('آشپزی با آنچه داری', 'Cook with what you have')}
          </p>
        </div>
        <IconButton icon={IconPlus} label={tr('دستور تازه', 'New recipe')} tone="accent" onClick={() => onOpen({ name: 'recipe-edit' })} />
      </div>

      <div className="rx-search">
        <label className="search">
          <span className="sr">{tr('جستجو', 'Search')}</span>
          <input value={query} placeholder={tr('جستجوی دستور', 'Search recipes')} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <span className="rx-filter-btn">
          <IconButton icon={IconSliders} label={tr('فیلترها', 'Filters')} onClick={() => setSheet(true)} />
          <Badge count={activeFilters(filter)} label={tr('فیلترهای فعال', 'Active filters')} />
        </span>
      </div>

      <div className="rx-quick" role="group" aria-label={tr('فیلترهای سریع', 'Quick filters')}>
        <button type="button" aria-pressed={!!filter.only_available} onClick={() => patch({ only_available: !filter.only_available || undefined })}>
          {tr('با مواد فعلی', 'With what I have')}
        </button>
        <button type="button" aria-pressed={!!filter.favorites} onClick={() => patch({ favorites: !filter.favorites || undefined })}>
          <IconHeart size={12} /> {tr('علاقه‌مندی', 'Favorites')}
        </button>
        <button type="button" aria-pressed={!!filter.mine} onClick={() => patch({ mine: !filter.mine || undefined })}>
          {tr('دستورهای من', 'My recipes')}
        </button>
        <button
          type="button"
          aria-pressed={filter.max_total_time_min === 20}
          onClick={() => patch({ max_total_time_min: filter.max_total_time_min === 20 ? undefined : 20 })}
        >
          <IconClock size={12} /> {tr('تا ۲۰ دقیقه', 'Under 20 min')}
        </button>
      </div>

      <QueryState queries={[recipesQuery]} rows={4} errorBody={tr('دستورها را نتوانستیم بخوانیم.', "We couldn't load recipes.")} />

      {featured ? (
        <button type="button" className="recipe-feature" onPointerDown={() => prefetchRecipe(featured.recipe_id)} onClick={() => onOpen({ name: 'recipe', id: featured.recipe_id })}>
          <span className="rf-plate">
            <span className="rf-top">
              <span className="rf-kicker">
                <IconSparkle size={11} /> {tr('پیشنهاد امروز', "Today's pick")}
              </span>
              <Ring value={featured.match_percentage} size="sm" />
            </span>
            <h2>{featured.title}</h2>
            {featured.reasons.length > 0 ? <span className="rf-why">{localDigits(featured.reasons.join(' · '))}</span> : null}
            <span className="rf-foot">
              <span className="rf-chip">
                <IconClock size={11} /> {toman(featured.prep_time_min + featured.cook_time_min)} {tr('دقیقه', 'min')}
              </span>
              <span className="rf-chip">
                <IconFlame size={11} /> {difficultyLabel[featured.difficulty] ?? featured.difficulty}
              </span>
              <span className="rf-chip">
                {toman(featured.available_items)} {tr('از', 'of')} {toman(featured.total_needed)}
              </span>
            </span>
          </span>
        </button>
      ) : null}

      {!filtering && suggestions.length > 1 ? (
        <div className="rx-rail" aria-label={tr('پیشنهادهای دیگر', 'More suggestions')}>
          {suggestions.slice(1).map((item) => (
            <button key={item.recipe_id} type="button" className="rx-tile" onPointerDown={() => prefetchRecipe(item.recipe_id)} onClick={() => onOpen({ name: 'recipe', id: item.recipe_id })}>
              <Ring value={item.match_percentage} size="sm" />
              <strong>{item.title}</strong>
              <small>{item.reasons[0] ? localDigits(item.reasons[0]) : meta(item)}</small>
            </button>
          ))}
        </div>
      ) : null}

      {recipes && recipes.length === 0 ? <p className="quiet">{tr('دستوری با این شرط نیست.', 'No recipes match.')}</p> : null}

      {recipes ? (
        <ul className="recipe-list">
          {recipes.map((recipe) => (
            <li key={recipe.recipe_id}>
              <button type="button" className="recipe-row" onPointerDown={() => prefetchRecipe(recipe.recipe_id)} onClick={() => onOpen({ name: 'recipe', id: recipe.recipe_id })}>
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
                  {recipe.expiring_items > 0 ? <Chip tone="warn">{toman(recipe.expiring_items)} {tr('رو به انقضا', 'expiring')}</Chip> : null}
                  {recipe.is_custom ? <Chip tone="ghost">{tr('من', 'Mine')}</Chip> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title={tr('فیلتر دستورها', 'Filter recipes')}>
        <div className="rx-sheet">
          <span className="rx-label">{tr('زمان کل', 'Total time')}</span>
          <Segment<Time>
            value={filter.max_total_time_min === undefined ? 'any' : (String(filter.max_total_time_min) as Time)}
            label={tr('زمان کل', 'Total time')}
            onChange={(value) => patch({ max_total_time_min: value === 'any' ? undefined : Number(value) })}
            options={[
              { id: 'any', label: tr('مهم نیست', 'Any') },
              { id: '20', label: tr('۲۰ دقیقه', '20 min') },
              { id: '45', label: tr('۴۵ دقیقه', '45 min') },
              { id: '90', label: tr('۹۰ دقیقه', '90 min') },
            ]}
          />
          <span className="rx-label">{tr('سختی', 'Difficulty')}</span>
          <Segment<Level>
            value={filter.difficulty ?? 'any'}
            label={tr('سختی', 'Difficulty')}
            onChange={(value) => patch({ difficulty: value === 'any' ? undefined : value })}
            options={[
              { id: 'any', label: tr('همه', 'All') },
              { id: 'easy', label: tr('آسان', 'Easy') },
              { id: 'medium', label: tr('متوسط', 'Medium') },
              { id: 'hard', label: tr('سخت', 'Hard') },
            ]}
          />
          <span className="rx-label">{tr('برچسب‌ها', 'Tags')}</span>
          <div className="rx-tags" role="group" aria-label={tr('برچسب‌ها', 'Tags')}>
            {TAGS.map((tag) => (
              <button key={tag} type="button" aria-pressed={filter.tags?.includes(tag) ?? false} onClick={() => toggleTag(tag)}>
                {tagLabel[tag]}
              </button>
            ))}
          </div>
          <Toggle
            on={!!filter.only_available}
            label={tr('فقط با مواد فعلی', 'Only with what I have')}
            hint={tr('دستورهایی که همهٔ مواد لازمشان در یخچال است', 'Recipes whose ingredients are all in the fridge')}
            onChange={(on) => patch({ only_available: on || undefined })}
          />
          <Toggle
            on={!!filter.favorites}
            label={tr('علاقه‌مندی‌ها', 'Favorites')}
            hint={tr('فقط دستورهایی که نشان کرده‌ای', "Only recipes you've saved")}
            onChange={(on) => patch({ favorites: on || undefined })}
          />
          <Toggle
            on={!!filter.mine}
            label={tr('دستورهای من', 'My recipes')}
            hint={tr('فقط دستورهایی که خودت نوشته‌ای', "Only recipes you've written")}
            onChange={(on) => patch({ mine: on || undefined })}
          />
          <div className="rx-sheet-actions">
            <Button tone="ghost" onClick={() => setFilter({})}>
              {tr('پاک کردن', 'Clear')}
            </Button>
            <Button tone="accent" onClick={() => setSheet(false)}>
              {recipes
                ? tr(`نمایش ${toman(recipes.length)} دستور`, `Show ${toman(recipes.length)} ${recipes.length === 1 ? 'recipe' : 'recipes'}`)
                : tr('نمایش  دستور', 'Show recipes')}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </>
  )
}
