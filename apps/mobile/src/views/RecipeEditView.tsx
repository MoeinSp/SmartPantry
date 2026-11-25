/* Create or edit a personal recipe: title, times, difficulty, tags, servings, ingredients and steps. */
import { useMemo, useState } from 'react'
import { useToast } from '../components/toast'
import { toman, unitLabel } from '../lib/format'
import { IconPlus, IconTrash } from '../lib/icons'
import { Button, FloatField, Segment, Status } from '../components/ui'
import { IconButton, NumberStepper } from '../components/controls'
import { QueryState } from '../components/QueryState'
import { useCatalogAll } from '../lib/queries'
import { TAGS, tagLabel, useRecipeActions, useRecipeAt } from '../lib/recipes'
import { blankLine, blankStep, bodyOf, empty, formOf, type Difficulty, type Form, type Line, type StepDraft } from '../lib/recipeForm'
import type { View } from '../lib/types'

export function RecipeEditView({ id, onOpen }: { id?: number; onOpen: (view: View) => void }) {
  const editing = id !== undefined
  const recipeQuery = useRecipeAt(id ?? 0, undefined, editing)
  const catalogQuery = useCatalogAll()
  const initial = editing ? (recipeQuery.data ? formOf(recipeQuery.data) : null) : empty()

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{editing ? 'ویرایش دستور' : 'دستور تازه'}</h1>
          <p className="sub">دستورهای تو فقط برای خودت است.</p>
        </div>
      </div>

      <QueryState queries={editing ? [recipeQuery, catalogQuery] : [catalogQuery]} rows={4} errorBody="اطلاعات لازم را نتوانستیم بخوانیم." />

      {initial ? <RecipeForm key={id ?? 'new'} id={id} initial={initial} catalogQuery={catalogQuery} onOpen={onOpen} /> : null}
    </>
  )
}

function RecipeForm({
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
  const catalog = useMemo(() => [...(catalogQuery.data ?? [])].sort((a, b) => a.name_fa.localeCompare(b.name_fa, 'fa')), [catalogQuery.data])
  const units = useMemo(() => new Map(catalog.map((item) => [item.ingredient_id, item.unit])), [catalog])
  const actions = useRecipeActions()
  const toast = useToast()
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
    actions.save.mutate(
      { id, body: result.body },
      {
        onSuccess: (saved) => {
          toast.show({ message: editing ? 'دستور ذخیره شد.' : 'دستور تازه ساخته شد.', tone: 'good' })
          onOpen({ name: 'recipe', id: saved.recipe_id })
        },
        onError: (caught) => setProblem(caught instanceof Error && caught.message ? caught.message : 'ذخیره نشد.'),
      },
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
          <FloatField label="نام دستور" value={form.title} maxLength={120} required onChange={(event) => patch({ title: event.target.value })} />

          <div className="rx-row">
            <span className="rx-label">آمادهسازی</span>
            <NumberStepper value={form.prep} min={0} max={600} step={5} label="زمان آمادهسازی" unit="دقیقه" onChange={(prep) => patch({ prep })} />
          </div>
          <div className="rx-row">
            <span className="rx-label">پخت</span>
            <NumberStepper value={form.cook} min={0} max={600} step={5} label="زمان پخت" unit="دقیقه" onChange={(cook) => patch({ cook })} />
          </div>
          <div className="rx-row">
            <span className="rx-label">برای چند نفر</span>
            <NumberStepper value={form.servings} min={1} max={50} label="تعداد نفرات" unit="نفر" onChange={(servings) => patch({ servings })} />
          </div>

          <span className="rx-label">سختی</span>
          <Segment<Difficulty>
            value={form.difficulty}
            label="سختی"
            className="trio"
            onChange={(difficulty) => patch({ difficulty })}
            options={[
              { id: 'easy', label: 'آسان' },
              { id: 'medium', label: 'متوسط' },
              { id: 'hard', label: 'سخت' },
            ]}
          />

          <span className="rx-label">برچسبها</span>
          <div className="rx-tags" role="group" aria-label="برچسبها">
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

          <h2 className="rx-section">مواد</h2>
          <ul className="rx-lines">
            {form.lines.map((line) => {
              const unit = line.ingredient_id === null ? undefined : units.get(line.ingredient_id)
              return (
                <li key={line.key}>
                  <label className="field select-field">
                    <span>ماده</span>
                    <select
                      value={line.ingredient_id ?? ''}
                      onChange={(event) => setLine(line.key, { ingredient_id: event.target.value ? Number(event.target.value) : null })}
                    >
                      <option value="">انتخاب کن</option>
                      {catalog.map((item) => (
                        <option key={item.ingredient_id} value={item.ingredient_id}>
                          {item.name_fa}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field rx-qty">
                    <span>مقدار{unit ? ` (${unitLabel[unit] ?? unit})` : ''}</span>
                    <input inputMode="decimal" value={line.qty} onChange={(event) => setLine(line.key, { qty: event.target.value })} />
                  </label>
                  <label className="rx-optional">
                    <input type="checkbox" checked={line.is_optional} onChange={(event) => setLine(line.key, { is_optional: event.target.checked })} />
                    اختیاری
                  </label>
                  <IconButton
                    icon={IconTrash}
                    label="حذف ماده"
                    size="sm"
                    disabled={form.lines.length === 1}
                    onClick={() => patch({ lines: form.lines.filter((item) => item.key !== line.key) })}
                  />
                </li>
              )
            })}
          </ul>
          <Button tone="ghost" onClick={() => patch({ lines: [...form.lines, blankLine()] })}>
            <IconPlus size={16} /> ماده دیگر
          </Button>

          <h2 className="rx-section">گامها</h2>
          <ol className="rx-steps">
            {form.steps.map((step, index) => (
              <li key={step.key}>
                <span className="step-no">{toman(index + 1)}</span>
                <label className="field">
                  <span>چه کنیم</span>
                  <textarea rows={2} value={step.body} maxLength={1000} onChange={(event) => setStep(step.key, { body: event.target.value })} />
                </label>
                <label className="field rx-qty">
                  <span>تایمر (دقیقه)</span>
                  <input inputMode="decimal" value={step.minutes} placeholder="—" onChange={(event) => setStep(step.key, { minutes: event.target.value })} />
                </label>
                <IconButton
                  icon={IconTrash}
                  label="حذف گام"
                  size="sm"
                  disabled={form.steps.length === 1}
                  onClick={() => patch({ steps: form.steps.filter((item) => item.key !== step.key) })}
                />
              </li>
            ))}
          </ol>
          <Button tone="ghost" onClick={() => patch({ steps: [...form.steps, blankStep()] })}>
            <IconPlus size={16} /> گام دیگر
          </Button>

          {problem ? <Status>{problem}</Status> : null}

          <Button type="submit" tone="accent" block size="lg" disabled={actions.save.isPending}>
            {actions.save.isPending ? 'در حال ذخیره' : editing ? 'ذخیرهٔ تغییرها' : 'ساختن دستور'}
          </Button>
        </form>
  )
}
