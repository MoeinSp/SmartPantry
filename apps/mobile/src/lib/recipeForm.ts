/* The personal-recipe form: its state, loading it from a recipe and turning it into a request. */
import { latinDigits, TAGS, type RecipeFull, type RecipeInput, type Tag } from './recipes'
import { tr } from './i18n'

export type Line = { key: string; ingredient_id: number | null; qty: string; is_optional: boolean }
export type StepDraft = { key: string; body: string; minutes: string }
export type Difficulty = 'easy' | 'medium' | 'hard'

export type Form = {
  title: string
  prep: number
  cook: number
  servings: number
  difficulty: Difficulty
  tags: Tag[]
  lines: Line[]
  steps: StepDraft[]
}

let seq = 0
const key = () => `k${++seq}`
export const blankLine = (): Line => ({ key: key(), ingredient_id: null, qty: '', is_optional: false })
export const blankStep = (): StepDraft => ({ key: key(), body: '', minutes: '' })

export const empty = (): Form => ({
  title: '',
  prep: 10,
  cook: 20,
  servings: 2,
  difficulty: 'easy',
  tags: [],
  lines: [blankLine()],
  steps: [blankStep()],
})

export function formOf(recipe: RecipeFull): Form {
  return {
    title: recipe.title,
    prep: recipe.prep_time_min,
    cook: recipe.cook_time_min,
    servings: recipe.base_servings,
    difficulty: (['easy', 'medium', 'hard'].includes(recipe.difficulty) ? recipe.difficulty : 'easy') as Difficulty,
    tags: recipe.tags.filter((tag): tag is Tag => (TAGS as readonly string[]).includes(tag)),
    lines: recipe.items.map((item) => ({ key: key(), ingredient_id: item.ingredient_id, qty: item.required_qty, is_optional: item.is_optional })),
    steps: recipe.steps.map((step) => ({
      key: key(),
      body: step.body,
      minutes: step.timer_sec ? String(Math.round((step.timer_sec / 60) * 100) / 100) : '',
    })),
  }
}

/** The request body, or the first thing that is wrong with the form. */
export function bodyOf(form: Form): { body: RecipeInput } | { problem: string } {
  const title = form.title.trim()
  if (title.length < 2) return { problem: tr('نام دستور را بنویس.', 'Enter a recipe name.') }
  const items = []
  const seen = new Set<number>()
  for (const line of form.lines) {
    if (line.ingredient_id === null && !line.qty.trim()) continue
    if (line.ingredient_id === null) return { problem: tr('برای هر ردیف یک ماده انتخاب کن.', 'Choose an ingredient for each row.') }
    const qty = Number(latinDigits(line.qty))
    if (!Number.isFinite(qty) || qty <= 0) return { problem: tr('مقدار هر ماده باید بیشتر از صفر باشد.', 'Each amount must be greater than zero.') }
    if (seen.has(line.ingredient_id)) return { problem: tr('یک ماده دو بار آمده.', 'An ingredient is listed twice.') }
    seen.add(line.ingredient_id)
    items.push({ ingredient_id: line.ingredient_id, qty: String(qty), is_optional: line.is_optional })
  }
  if (items.length === 0) return { problem: tr('دست کم یک ماده لازم است.', 'Add at least one ingredient.') }
  const steps = []
  for (const step of form.steps) {
    const body = step.body.trim()
    if (!body) continue
    const minutes = step.minutes.trim() ? Number(latinDigits(step.minutes)) : 0
    if (!Number.isFinite(minutes) || minutes < 0) return { problem: tr('زمان گام‌ها باید عدد باشد.', 'Step times must be numbers.') }
    steps.push({ body, timer_sec: minutes > 0 ? Math.round(minutes * 60) : null })
  }
  if (steps.length === 0) return { problem: tr('دست کم یک گام بنویس.', 'Write at least one step.') }
  return {
    body: {
      title,
      prep_time_min: form.prep,
      cook_time_min: form.cook,
      servings: form.servings,
      difficulty: form.difficulty,
      tags: form.tags,
      items,
      steps,
    },
  }
}
