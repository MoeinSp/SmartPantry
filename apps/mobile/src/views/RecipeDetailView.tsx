import { useState } from 'react'
import { tap } from '../lib/native'
import { useToast } from '../components/toast'
import { difficultyLabel, localDigits, toman, unitLabel } from '../lib/format'
import { IconAlert, IconBag, IconCheck, IconChef, IconEdit, IconFlame, IconHeart, IconLeaf, IconStar, IconTimer, IconTrash } from '../lib/icons'
import { BlockHead, Button, Ring, Status } from '../components/ui'
import { Chip, IconButton, NumberStepper } from '../components/controls'
import { BottomSheet, Dialog } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import { loadPrefs } from '../prefs'
import { clock, tagLabel, useCookPreview, useMissing, useRecipeActions, useRecipeAt, type Tag } from '../lib/recipes'
import type { RecipeItem, View } from '../lib/types'

function fillOf(item: RecipeItem): number {
  const required = Number(item.required_qty)
  if (!Number.isFinite(required) || required <= 0) return 100
  return Math.max(6, Math.min(100, (Number(item.on_hand_qty) / required) * 100))
}

function errorOf(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback
}

export function RecipeDetailView({ id, onOpen }: { id: number; onOpen: (view: View) => void }) {
  const [servings, setServings] = useState<number | undefined>(undefined)
  const actions = useRecipeActions()
  // Once a delete starts, stop reading this recipe; it is about to stop existing.
  const live = actions.remove.isIdle || actions.remove.isError
  const recipeQuery = useRecipeAt(id, servings, live)
  const recipe = recipeQuery.data ?? null
  const toast = useToast()
  const [previewOpen, setPreviewOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const previewQuery = useCookPreview(id, servings, previewOpen && live)
  const missingQuery = useMissing(id, servings, live)
  const missing = missingQuery.data ?? []


  const shown = servings ?? recipe?.servings ?? 1

  function cook() {
    if (!recipe) return
    setError('')
    actions.cook.mutate(
      { id, servings },
      {
        onSuccess: (event) => {
          setPreviewOpen(false)
          tap('success')
          toast.undoable(`«${recipe.title}» پخته شد؛ موجودی کم شد.`, () =>
            actions.undo.mutate(event.event_id, {
              onSuccess: () => toast.show({ message: 'پخت برگردانده شد؛ موجودی سر جایش است.', tone: 'good' }),
              onError: (caught) => toast.show({ message: errorOf(caught, 'برگرداندن نشد.'), tone: 'warn' }),
            }),
          )
        },
        onError: (caught) => setError(errorOf(caught, 'موجودی برای این دستور کافی نیست')),
      },
    )
  }

  function startCook() {
    if (loadPrefs().confirmCook) setPreviewOpen(true)
    else cook()
  }

  function addMissing() {
    actions.addMissing.mutate(
      { id, servings },
      {
        onSuccess: (rows) => {
          tap('success')
          toast.show({ message: `${toman(rows.length)} قلم به سبد خرید رفت.`, tone: 'good' })
        },
        onError: (caught) => toast.show({ message: errorOf(caught, 'به سبد خرید نرفت.'), tone: 'warn' }),
      },
    )
  }

  function setMeta(patch: { is_favorite?: boolean; rating?: number | null; note?: string | null }) {
    actions.setMeta.mutate({ id, patch }, { onError: (caught) => toast.show({ message: errorOf(caught, 'ذخیره نشد.'), tone: 'warn' }) })
  }

  function remove() {
    actions.remove.mutate(id, {
      onSuccess: () => {
        toast.show({ message: 'دستور پاک شد.', tone: 'good' })
        onOpen({ name: 'recipes' })
      },
      onError: (caught) => toast.show({ message: errorOf(caught, 'پاک نشد.'), tone: 'warn' }),
    })
  }

  const nutrition = recipe?.nutrition ?? null
  const needed = recipe?.items.filter((item) => !item.is_optional) ?? []
  const short = needed.filter((item) => item.is_missing)
  const canCook = recipe !== null && needed.length > 0 && short.length === 0
  const timed = recipe?.steps.filter((step) => step.timer_sec).length ?? 0

  return (
    <>
      <QueryState queries={[recipeQuery]} rows={3} errorBody="این دستور را نتوانستیم بخوانیم." />

      {recipe ? (
        <>
          <section className="recipe-hero">
            <div className="rh-title">
              <span className="sub">
                <IconLeaf size={12} /> {toman(recipe.match_percentage)}٪ پوشش مواد
                {recipe.expiring_items > 0 ? ` · ${toman(recipe.expiring_items)} مادهٔ رو به انقضا` : ''}
              </span>
              <h1>{recipe.title}</h1>
            </div>
            <div className="rx-hero-actions">
              <IconButton
                icon={IconHeart}
                label={recipe.is_favorite ? 'حذف از علاقهمندیها' : 'افزودن به علاقهمندیها'}
                tone={recipe.is_favorite ? 'accent' : undefined}
                aria-pressed={recipe.is_favorite}
                onClick={() => setMeta({ is_favorite: !recipe.is_favorite })}
              />
              {recipe.is_custom ? (
                <>
                  <IconButton icon={IconEdit} label="ویرایش" onClick={() => onOpen({ name: 'recipe-edit', id })} />
                  <IconButton icon={IconTrash} label="پاک کردن" onClick={() => setConfirmDelete(true)} />
                </>
              ) : null}
            </div>
            <div className="row-line">
              <Ring value={recipe.match_percentage} size="lg" />
              <span className="sub">
                {toman(recipe.available_items)} از {toman(recipe.total_needed)} مادهٔ لازم همین حالا در یخچال است.
              </span>
            </div>
            {recipe.tags.length > 0 ? (
              <div className="rx-chips">
                {recipe.tags.map((tag) => (
                  <Chip key={tag} tone="ghost">
                    {tagLabel[tag as Tag] ?? tag}
                  </Chip>
                ))}
              </div>
            ) : null}
          </section>

          <div className="facts">
            <div>
              <span>آمادهسازی</span>
              <b>{toman(recipe.prep_time_min)} دقیقه</b>
            </div>
            <div>
              <span>پخت</span>
              <b>{toman(recipe.cook_time_min)} دقیقه</b>
            </div>
            <div>
              <span>سطح</span>
              <b>{difficultyLabel[recipe.difficulty] ?? recipe.difficulty}</b>
            </div>
          </div>

          <section className="block rx-servings">
            <BlockHead title="چند نفر؟" />
            <NumberStepper value={shown} min={1} max={50} label="تعداد نفرات" unit="نفر" onChange={setServings} />
            {shown !== recipe.base_servings ? (
              <small className="quiet">مقدارها از دستور {toman(recipe.base_servings)} نفره حساب شده.</small>
            ) : null}
          </section>

          {nutrition ? (
            <section className="block">
              <BlockHead title="ارزش غذایی" />
              <div className="facts">
                <div>
                  <span>کالری هر نفر</span>
                  <b>{toman(Math.round(Number(nutrition.calories_per_serving)))}</b>
                </div>
                <div>
                  <span>پروتئین هر نفر</span>
                  <b>{nutrition.protein_per_serving === null ? '—' : `${toman(Math.round(Number(nutrition.protein_per_serving)))} گرم`}</b>
                </div>
                <div>
                  <span>کالری کل</span>
                  <b>{toman(Math.round(Number(nutrition.calories)))}</b>
                </div>
              </div>
              {!nutrition.complete ? <small className="quiet">برای بعضی مواد اطلاعات غذایی نداریم؛ عددها تقریبی است.</small> : null}
            </section>
          ) : null}

          <section className="block">
            <BlockHead title="مواد" />
            {short.length > 0 ? (
              <p className="warn" style={{ marginBottom: 8 }}>
                <IconAlert size={13} /> {toman(short.length)} قلم کم است
              </p>
            ) : (
              <p className="ok-note" style={{ marginBottom: 8 }}>
                <IconCheck size={13} /> همهٔ مواد لازم کافی است
              </p>
            )}
            <ul className="ingredients">
              {recipe.items.map((item) => {
                const state = item.is_optional ? 'optional' : item.is_missing ? 'short' : 'ok'
                const tag = item.is_optional ? 'اختیاری' : state === 'ok' ? 'کافی' : 'کم است'
                return (
                  <li key={item.ingredient_id} className={state}>
                    <div className="line">
                      <strong>{item.name_fa}</strong>
                      <em className="tag">{tag}</em>
                    </div>
                    <span className="meter" aria-hidden="true">
                      <i style={{ width: `${fillOf(item)}%` }} />
                    </span>
                    <small>
                      لازم {toman(item.required_qty)} {unitLabel[item.unit] ?? item.unit} · موجود {toman(item.on_hand_qty)}{' '}
                      {unitLabel[item.unit] ?? item.unit}
                    </small>
                  </li>
                )
              })}
            </ul>
            {missing.length > 0 ? (
              <Button tone="ghost" block className="rx-missing" disabled={actions.addMissing.isPending} onClick={addMissing}>
                <IconBag size={16} /> {toman(missing.length)} قلم کموکسر به سبد خرید
              </Button>
            ) : null}
          </section>

          <section className="block">
            <BlockHead title="روش" />
            <ol className="steps">
              {recipe.steps.map((step) => (
                <li key={step.position}>
                  <span className="step-no">{toman(step.position)}</span>
                  <p>
                    {step.body}
                    {step.timer_sec ? (
                      <span className="rx-step-timer">
                        <IconTimer size={11} /> {localDigits(clock(step.timer_sec))}
                      </span>
                    ) : null}
                  </p>
                </li>
              ))}
            </ol>
            <Button tone="ink" block className="rx-cookmode" onClick={() => onOpen({ name: 'cook', id, servings })}>
              <IconChef size={16} /> حالت آشپزی{timed > 0 ? ` · ${toman(timed)} تایمر` : ''}
            </Button>
          </section>

          <section className="block">
            <BlockHead title="نظر تو" />
            <div className="rx-stars" role="radiogroup" aria-label="امتیاز">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={recipe.rating === value}
                  aria-label={`${toman(value)} ستاره`}
                  className={(recipe.rating ?? 0) >= value ? 'on' : undefined}
                  onClick={() => setMeta({ rating: recipe.rating === value ? null : value })}
                >
                  <IconStar size={22} />
                </button>
              ))}
            </div>
            <NoteField key={recipe.note ?? ''} saved={recipe.note ?? null} onSave={(note) => setMeta({ note })} />
          </section>

          {error ? <Status>{error}</Status> : null}

          <div className="block">
            <Button tone="accent" block size="lg" disabled={!canCook || actions.cook.isPending} onClick={startCook}>
              <IconFlame size={17} />
              {actions.cook.isPending ? 'در حال ثبت' : canCook ? `برای ${toman(shown)} نفر بپز` : 'مواد لازم کامل نیست'}
            </Button>
            <p className="cook-note" style={{ marginTop: 10 }}>
              {canCook
                ? 'اول مواد نزدیک به انقضا مصرف میشود؛ تا ۲۴ ساعت میتوانی پخت را برگردانی.'
                : 'تا مواد لازم به اندازهٔ دستور نباشد، پخت ثبت نمیشود.'}
            </p>
          </div>

          <BottomSheet open={previewOpen} onClose={() => setPreviewOpen(false)} title="پیش از پخت">
            <QueryState queries={[previewQuery]} rows={3} errorBody="پیشنمایش را نتوانستیم بخوانیم." />
            {previewQuery.data ? (
              <>
                <ul className="rx-preview">
                  {previewQuery.data.lines.map((line) => (
                    <li key={line.ingredient_id} data-status={line.status}>
                      <strong>{line.name_fa}</strong>
                      <small>
                        {line.status === 'skipped'
                          ? 'اختیاری؛ کم نمیشود'
                          : `${toman(line.have)} → ${toman(line.after)} ${unitLabel[line.unit] ?? line.unit}`}
                      </small>
                      <em>
                        {line.status === 'skipped' ? '' : `−${toman(line.need)}`}
                      </em>
                    </li>
                  ))}
                </ul>
                {error ? <Status>{error}</Status> : null}
                <Button tone="accent" block size="lg" disabled={!previewQuery.data.can_cook || actions.cook.isPending} onClick={cook}>
                  <IconFlame size={17} /> {previewQuery.data.can_cook ? 'حتماً بپز' : 'موجودی کافی نیست'}
                </Button>
              </>
            ) : null}
          </BottomSheet>

          <Dialog
            open={confirmDelete}
            onClose={() => setConfirmDelete(false)}
            title="این دستور پاک شود؟"
            actions={
              <>
                <Button tone="ghost" onClick={() => setConfirmDelete(false)}>
                  نه
                </Button>
                <Button tone="accent" disabled={actions.remove.isPending} onClick={remove}>
                  پاک کن
                </Button>
              </>
            }
          >
            «{recipe.title}» و امتیاز و یادداشتش پاک میشود.
          </Dialog>
        </>
      ) : null}
    </>
  )
}

function NoteField({ saved, onSave }: { saved: string | null; onSave: (note: string | null) => void }) {
  const [note, setNote] = useState(saved ?? '')
  return (
    <label className="field rx-note">
      <span>یادداشت</span>
      <textarea
        value={note}
        rows={3}
        maxLength={2000}
        placeholder="مثلاً: نمکش را کمتر کن"
        onChange={(event) => setNote(event.target.value)}
        onBlur={() => {
          const next = note.trim() || null
          if (next !== saved) onSave(next)
        }}
      />
    </label>
  )
}
