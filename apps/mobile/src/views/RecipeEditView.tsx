/* Create or edit a personal recipe: title, times, difficulty, tags, servings, ingredients and steps. */
import { useMemo, useState } from 'react'
import { useToast } from '../components/toast'
import { toman, unitLabel } from '../lib/format'
import { IconPlus, IconTrash } from '../lib/icons'
import { Button, FloatField, Segment, Status } from '../components/ui'
import { IconButton, NumberStepper } from '../components/controls'
import { QueryState } from '../components/QueryState'
import { useCatalogAll } from '../lib/queries'
import { TAGS, tagLabel, useRecipeActions, useRecipeAt, type RecipeFull, type RecipeInput } from '../lib/recipes'
import { blankLine, blankStep, bodyOf, empty, formOf, type Difficulty, type Form, type Line, type StepDraft } from '../lib/recipeForm'
import type { View } from '../lib/types'
import { tr } from '../lib/i18n'

export function RecipeEditView({ id, onOpen }: { id?: number; onOpen: (view: View) => void }) {
  const editing = id !== undefined
  const recipeQuery = useRecipeAt(id ?? 0, undefined, editing)
  const catalogQuery = useCatalogAll()
  const initial = editing ? (recipeQuery.data ? formOf(recipeQuery.data) : null) : empty()

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{editing ? tr('ویرایش دستور', 'Edit recipe') : tr('دستور تازه', 'New recipe')}</h1>
          <p className="sub">{tr('دستورهای تو فقط برای خودت است.', 'Your recipes are visible only to you.')}</p>
        </div>
      </div>

      <QueryState queries={editing ? [recipeQuery, catalogQuery] : [catalogQuery]} rows={4} errorBody={tr('اطلاعات لازم را نتوانستیم بخوانیم.', 'We could not load the required data.')} />

      {initial ? <PersonalRecipeForm key={id ?? 'new'} id={id} initial={initial} catalogQuery={catalogQuery} onOpen={onOpen} /> : null}
    </>
  )
}

function PersonalRecipeForm({
  id,
  initial,
  catalogQuery,
  onOpen,
}: {
  id?: number
  initial: Form
  catalogQuery: ReturnType<typeof useCatalogAll>
  onOpen: (view: View) => void
}) {
  const editing = id !== undefined
  const actions = useRecipeActions()
  const toast = useToast()
  return (
    <RecipeForm
      initial={initial}
      catalog={catalogQuery.data ?? []}
      pending={actions.save.isPending}
      submitLabel={editing ? tr('ذخیرهٔ تغییرها', 'Save changes') : tr('ساختن دستور', 'Create recipe')}
      save={(body) => actions.save.mutateAsync({ id, body })}
      onSaved={(saved) => {
        toast.show({ message: editing ? tr('دستور ذخیره شد.', 'Recipe saved.') : tr('دستور تازه ساخته شد.', 'New recipe created.'), tone: 'good' })
        onOpen({ name: 'recipe', id: saved.recipe_id })
      }}
    />
  )
}

export type RecipeFormIngredient = { ingredient_id: number; name_fa: string; unit: string }

/** The recipe fields and their checks; the caller decides where the recipe is saved. */
export function RecipeForm({
  initial,
  catalog: unsorted,
  pending,
  submitLabel,
  save: persist,
  onSaved,
}: {
  initial: Form
  catalog: RecipeFormIngredient[]
  pending: boolean
  submitLabel: string
  save: (body: RecipeInput) => Promise<RecipeFull>
  onSaved: (saved: RecipeFull) => void
}) {
  const catalog = useMemo(() => [...unsorted].sort((a, b) => a.name_fa.localeCompare(b.name_fa, 'fa')), [unsorted])
  const units = useMemo(() => new Map(catalog.map((item) => [item.ingredient_id, item.unit])), [catalog])
  const [form, setForm] = useState<Form>(initial)
  const [problem, setProblem] = useState('')


  const patch = (next: Partial<Form>) => setForm((current) => ({ ...current, ...next }))
  const setLine = (at: string, next: Partial<Line>) =>
    patch({ lines: form.lines.map((line) => (line.key === at ? { ...line, ...next } : line)) })
  const setStep = (at: string, next: Partial<StepDraft>) =>
    patch({ steps: form.steps.map((step) => (step.key === at ? { ...step, ...next } : step)) })

  function save() {
    const result = bodyOf(form)
    if ('problem' in result) {
      setProblem(result.problem)
      return
    }
    setProblem('')
    persist(result.body).then(onSaved, (caught: unknown) =>
      setProblem(caught instanceof Error && caught.message ? caught.message : tr('ذخیره نشد.', 'Could not save.')),
    )
  }

  return (
        <form
          className="rx-form"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <FloatField label={tr('نام دستور', 'Recipe name')} value={form.title} maxLength={120} required onChange={(event) => patch({ title: event.target.value })} />

          <div className="rx-row">
            <span className="rx-label">{tr('آماده‌سازی', 'Prep')}</span>
            <NumberStepper value={form.prep} min={0} max={600} step={5} label={tr('زمان آماده‌سازی', 'Prep time')} unit={tr('دقیقه', 'min')} onChange={(prep) => patch({ prep })} />
          </div>
          <div className="rx-row">
            <span className="rx-label">{tr('پخت', 'Cook')}</span>
            <NumberStepper value={form.cook} min={0} max={600} step={5} label={tr('زمان پخت', 'Cook time')} unit={tr('دقیقه', 'min')} onChange={(cook) => patch({ cook })} />
          </div>
          <div className="rx-row">
            <span className="rx-label">{tr('برای چند نفر', 'Servings')}</span>
            <NumberStepper value={form.servings} min={1} max={50} label={tr('تعداد نفرات', 'Number of servings')} unit={tr('نفر', 'servings')} onChange={(servings) => patch({ servings })} />
          </div>

          <span className="rx-label">{tr('سختی', 'Difficulty')}</span>
          <Segment<Difficulty>
            value={form.difficulty}
            label={tr('سختی', 'Difficulty')}
            className="trio"
            onChange={(difficulty) => patch({ difficulty })}
            options={[
              { id: 'easy', label: tr('آسان', 'Easy') },
              { id: 'medium', label: tr('متوسط', 'Medium') },
              { id: 'hard', label: tr('سخت', 'Hard') },
            ]}
          />

          <span className="rx-label">{tr('برچسب‌ها', 'Tags')}</span>
          <div className="rx-tags" role="group" aria-label={tr('برچسب‌ها', 'Tags')}>
            {TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                aria-pressed={form.tags.includes(tag)}
                onClick={() => patch({ tags: form.tags.includes(tag) ? form.tags.filter((item) => item !== tag) : [...form.tags, tag] })}
              >
                {tagLabel[tag]}
              </button>
            ))}
          </div>

          <h2 className="rx-section">{tr('مواد', 'Ingredients')}</h2>
          <ul className="rx-lines">
            {form.lines.map((line) => {
              const unit = line.ingredient_id === null ? undefined : units.get(line.ingredient_id)
              return (
                <li key={line.key}>
                  <label className="field select-field">
                    <span>{tr('ماده', 'Ingredient')}</span>
                    <select
                      value={line.ingredient_id ?? ''}
                      onChange={(event) => setLine(line.key, { ingredient_id: event.target.value ? Number(event.target.value) : null })}
                    >
                      <option value="">{tr('انتخاب کن', 'Choose')}</option>
                      {catalog.map((item) => (
                        <option key={item.ingredient_id} value={item.ingredient_id}>
                          {item.name_fa}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field rx-qty">
                    <span>{tr('مقدار', 'Quantity')}{unit ? ` (${unitLabel[unit] ?? unit})` : ''}</span>
                    <input inputMode="decimal" value={line.qty} onChange={(event) => setLine(line.key, { qty: event.target.value })} />
                  </label>
                  <label className="rx-optional">
                    <input type="checkbox" checked={line.is_optional} onChange={(event) => setLine(line.key, { is_optional: event.target.checked })} />
                    {tr('اختیاری', 'Optional')}
                  </label>
                  <IconButton
                    icon={IconTrash}
                    label={tr('حذف ماده', 'Remove ingredient')}
                    size="sm"
                    disabled={form.lines.length === 1}
                    onClick={() => patch({ lines: form.lines.filter((item) => item.key !== line.key) })}
                  />
                </li>
              )
            })}
          </ul>
          <Button tone="ghost" onClick={() => patch({ lines: [...form.lines, blankLine()] })}>
            <IconPlus size={16} /> {tr('ماده دیگر', 'Another ingredient')}
          </Button>

          <h2 className="rx-section">{tr('گام‌ها', 'Steps')}</h2>
          <ol className="rx-steps">
            {form.steps.map((step, index) => (
              <li key={step.key}>
                <span className="step-no">{toman(index + 1)}</span>
                <label className="field">
                  <span>{tr('چه کنیم', 'What to do')}</span>
                  <textarea rows={2} value={step.body} maxLength={1000} onChange={(event) => setStep(step.key, { body: event.target.value })} />
                </label>
                <label className="field rx-qty">
                  <span>{tr('تایمر (دقیقه)', 'Timer (min)')}</span>
                  <input inputMode="decimal" value={step.minutes} placeholder="—" onChange={(event) => setStep(step.key, { minutes: event.target.value })} />
                </label>
                <IconButton
                  icon={IconTrash}
                  label={tr('حذف گام', 'Remove step')}
                  size="sm"
                  disabled={form.steps.length === 1}
                  onClick={() => patch({ steps: form.steps.filter((item) => item.key !== step.key) })}
                />
              </li>
            ))}
          </ol>
          <Button tone="ghost" onClick={() => patch({ steps: [...form.steps, blankStep()] })}>
            <IconPlus size={16} /> {tr('گام دیگر', 'Another step')}
          </Button>

          {problem ? <Status>{problem}</Status> : null}

          <Button type="submit" tone="accent" block size="lg" disabled={pending}>
            {pending ? tr('در حال ذخیره', 'Saving') : submitLabel}
          </Button>
        </form>
  )
}
