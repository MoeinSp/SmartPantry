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
import { tr } from '../lib/i18n'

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
          toast.undoable(tr(`«${recipe.title}» پخته شد؛ موجودی کم شد.`, `“${recipe.title}” cooked; stock updated.`), () =>
            actions.undo.mutate(event.event_id, {
              onSuccess: () => toast.show({ message: tr('پخت برگردانده شد؛ موجودی سر جایش است.', 'Cooking undone; stock restored.'), tone: 'good' }),
              onError: (caught) => toast.show({ message: errorOf(caught, tr('برگرداندن نشد.', 'Could not undo.')), tone: 'warn' }),
            }),
          )
        },
        onError: (caught) => setError(errorOf(caught, tr('موجودی برای این دستور کافی نیست', 'Not enough stock for this recipe'))),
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
          toast.show({ message: tr(`${toman(rows.length)} قلم به سبد خرید رفت.`, `${toman(rows.length)} ${rows.length === 1 ? 'item' : 'items'} added to the shopping list.`), tone: 'good' })
        },
        onError: (caught) => toast.show({ message: errorOf(caught, tr('به سبد خرید نرفت.', 'Could not add to the shopping list.')), tone: 'warn' }),
      },
    )
  }

  function setMeta(patch: { is_favorite?: boolean; rating?: number | null; note?: string | null }) {
    actions.setMeta.mutate({ id, patch }, { onError: (caught) => toast.show({ message: errorOf(caught, tr('ذخیره نشد.', 'Could not save.')), tone: 'warn' }) })
  }

  function remove() {
    actions.remove.mutate(id, {
      onSuccess: () => {
        toast.show({ message: tr('دستور پاک شد.', 'Recipe deleted.'), tone: 'good' })
        onOpen({ name: 'recipes' })
      },
      onError: (caught) => toast.show({ message: errorOf(caught, tr('پاک نشد.', 'Could not delete.')), tone: 'warn' }),
    })
  }

  const nutrition = recipe?.nutrition ?? null
  const needed = recipe?.items.filter((item) => !item.is_optional) ?? []
  const short = needed.filter((item) => item.is_missing)
  const canCook = recipe !== null && needed.length > 0 && short.length === 0
  const timed = recipe?.steps.filter((step) => step.timer_sec).length ?? 0

  return (
    <>
      <QueryState queries={[recipeQuery]} rows={3} errorBody={tr('این دستور را نتوانستیم بخوانیم.', 'We could not load this recipe.')} />

      {recipe ? (
        <>
          <section className="recipe-hero">
            <div className="rh-title">
              <span className="sub">
                <IconLeaf size={12} /> {tr(`${toman(recipe.match_percentage)}٪ پوشش مواد`, `${toman(recipe.match_percentage)}% ingredient match`)}
                {recipe.expiring_items > 0 ? tr(` · ${toman(recipe.expiring_items)} مادهٔ رو به انقضا`, ` · ${toman(recipe.expiring_items)} expiring soon`) : ''}
              </span>
              <h1>{recipe.title}</h1>
            </div>
            <div className="rx-hero-actions">
              <IconButton
                icon={IconHeart}
                label={recipe.is_favorite ? tr('حذف از علاقه‌مندی‌ها', 'Remove from favorites') : tr('افزودن به علاقه‌مندی‌ها', 'Add to favorites')}
                tone={recipe.is_favorite ? 'accent' : undefined}
                aria-pressed={recipe.is_favorite}
                onClick={() => setMeta({ is_favorite: !recipe.is_favorite })}
              />
              {recipe.is_custom ? (
                <>
                  <IconButton icon={IconEdit} label={tr('ویرایش', 'Edit')} onClick={() => onOpen({ name: 'recipe-edit', id })} />
                  <IconButton icon={IconTrash} label={tr('پاک کردن', 'Delete')} onClick={() => setConfirmDelete(true)} />
                </>
              ) : null}
            </div>
            <div className="row-line">
              <Ring value={recipe.match_percentage} size="lg" />
              <span className="sub">
                {tr(
                  `${toman(recipe.available_items)} از ${toman(recipe.total_needed)} مادهٔ لازم همین حالا در یخچال است.`,
                  `${toman(recipe.available_items)} of ${toman(recipe.total_needed)} needed ingredients are in your pantry now.`,
                )}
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
              <span>{tr('آماده‌سازی', 'Prep')}</span>
              <b>{tr(`${toman(recipe.prep_time_min)} دقیقه`, `${toman(recipe.prep_time_min)} min`)}</b>
            </div>
            <div>
              <span>{tr('پخت', 'Cook')}</span>
              <b>{tr(`${toman(recipe.cook_time_min)} دقیقه`, `${toman(recipe.cook_time_min)} min`)}</b>
            </div>
            <div>
              <span>{tr('سطح', 'Difficulty')}</span>
              <b>{difficultyLabel[recipe.difficulty] ?? recipe.difficulty}</b>
            </div>
          </div>

          <section className="block rx-servings">
            <BlockHead title={tr('چند نفر؟', 'Servings')} />
            <NumberStepper value={shown} min={1} max={50} label={tr('تعداد نفرات', 'Number of servings')} unit={tr('نفر', 'servings')} onChange={setServings} />
            {shown !== recipe.base_servings ? (
              <small className="quiet">{tr(`مقدارها از دستور ${toman(recipe.base_servings)} نفره حساب شده.`, `Amounts are scaled from a ${toman(recipe.base_servings)}-serving recipe.`)}</small>
            ) : null}
          </section>

          {nutrition ? (
            <section className="block">
              <BlockHead title={tr('ارزش غذایی', 'Nutrition')} />
              <div className="facts">
                <div>
                  <span>{tr('کالری هر نفر', 'Calories per serving')}</span>
                  <b>{toman(Math.round(Number(nutrition.calories_per_serving)))}</b>
                </div>
                <div>
                  <span>{tr('پروتئین هر نفر', 'Protein per serving')}</span>
                  <b>{nutrition.protein_per_serving === null ? '—' : tr(`${toman(Math.round(Number(nutrition.protein_per_serving)))} گرم`, `${toman(Math.round(Number(nutrition.protein_per_serving)))} g`)}</b>
                </div>
                <div>
                  <span>{tr('کالری کل', 'Total calories')}</span>
                  <b>{toman(Math.round(Number(nutrition.calories)))}</b>
                </div>
              </div>
              {!nutrition.complete ? <small className="quiet">{tr('برای بعضی مواد اطلاعات غذایی نداریم؛ عددها تقریبی است.', 'Some ingredients have no nutrition data; figures are approximate.')}</small> : null}
            </section>
          ) : null}

          <section className="block">
            <BlockHead title={tr('مواد', 'Ingredients')} />
            {short.length > 0 ? (
              <p className="warn" style={{ marginBottom: 8 }}>
                <IconAlert size={13} /> {tr(`${toman(short.length)} قلم کم است`, `${toman(short.length)} ${short.length === 1 ? 'item is' : 'items are'} short`)}
              </p>
            ) : (
              <p className="ok-note" style={{ marginBottom: 8 }}>
                <IconCheck size={13} /> {tr('همهٔ مواد لازم کافی است', 'You have everything you need')}
              </p>
            )}
            <ul className="ingredients">
              {recipe.items.map((item) => {
                const state = item.is_optional ? 'optional' : item.is_missing ? 'short' : 'ok'
                const tag = item.is_optional ? tr('اختیاری', 'Optional') : state === 'ok' ? tr('کافی', 'Enough') : tr('کم است', 'Short')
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
                      {tr('لازم', 'Need')} {toman(item.required_qty)} {unitLabel[item.unit] ?? item.unit} · {tr('موجود', 'Have')} {toman(item.on_hand_qty)}{' '}
                      {unitLabel[item.unit] ?? item.unit}
                    </small>
                  </li>
                )
              })}
            </ul>
            {missing.length > 0 ? (
              <Button tone="ghost" block className="rx-missing" disabled={actions.addMissing.isPending} onClick={addMissing}>
                <IconBag size={16} />{' '}
                {tr(
                  `${toman(missing.length)} قلم کم‌و‌کسر به سبد خرید`,
                  `Add ${toman(missing.length)} missing ${missing.length === 1 ? 'item' : 'items'} to the shopping list`,
                )}
              </Button>
            ) : null}
          </section>

          <section className="block">
            <BlockHead title={tr('روش', 'Method')} />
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
              <IconChef size={16} /> {tr('حالت آشپزی', 'Cooking mode')}
              {timed > 0 ? tr(` · ${toman(timed)} تایمر`, ` · ${toman(timed)} ${timed === 1 ? 'timer' : 'timers'}`) : ''}
            </Button>
          </section>

          <section className="block">
            <BlockHead title={tr('نظر تو', 'Your review')} />
            <div className="rx-stars" role="radiogroup" aria-label={tr('امتیاز', 'Rating')}>
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={recipe.rating === value}
                  aria-label={tr(`${toman(value)} ستاره`, `${toman(value)} ${value === 1 ? 'star' : 'stars'}`)}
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
              {actions.cook.isPending ? tr('در حال ثبت', 'Saving') : canCook ? tr(`برای ${toman(shown)} نفر بپز`, `Cook for ${toman(shown)}`) : tr('مواد لازم کامل نیست', 'Ingredients missing')}
            </Button>
            <p className="cook-note" style={{ marginTop: 10 }}>
              {canCook
                ? tr('اول مواد نزدیک به انقضا مصرف می‌شود؛ تا ۲۴ ساعت می‌توانی پخت را برگردانی.', 'Items closest to expiry are used first; you can undo cooking within 24 hours.')
                : tr('تا مواد لازم به اندازهٔ دستور نباشد، پخت ثبت نمی‌شود.', 'Cooking cannot be recorded until you have enough of every ingredient.')}
            </p>
          </div>

          <BottomSheet open={previewOpen} onClose={() => setPreviewOpen(false)} title={tr('پیش از پخت', 'Before cooking')}>
            <QueryState queries={[previewQuery]} rows={3} errorBody={tr('پیش‌نمایش را نتوانستیم بخوانیم.', 'We could not load the preview.')} />
            {previewQuery.data ? (
              <>
                <ul className="rx-preview">
                  {previewQuery.data.lines.map((line) => (
                    <li key={line.ingredient_id} data-status={line.status}>
                      <strong>{line.name_fa}</strong>
                      <small>
                        {line.status === 'skipped'
                          ? tr('اختیاری؛ کم نمی‌شود', 'Optional; not deducted')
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
                  <IconFlame size={17} /> {previewQuery.data.can_cook ? tr('حتماً بپز', 'Cook it') : tr('موجودی کافی نیست', 'Not enough stock')}
                </Button>
              </>
            ) : null}
          </BottomSheet>

          <Dialog
            open={confirmDelete}
            onClose={() => setConfirmDelete(false)}
            title={tr('این دستور پاک شود؟', 'Delete this recipe?')}
            actions={
              <>
                <Button tone="ghost" onClick={() => setConfirmDelete(false)}>
                  {tr('نه', 'No')}
                </Button>
                <Button tone="accent" disabled={actions.remove.isPending} onClick={remove}>
                  {tr('پاک کن', 'Delete')}
                </Button>
              </>
            }
          >
            {tr(`«${recipe.title}» و امتیاز و یادداشتش پاک می‌شود.`, `“${recipe.title}” and its rating and note will be deleted.`)}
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
      <span>{tr('یادداشت', 'Note')}</span>
      <textarea
        value={note}
        rows={3}
        maxLength={2000}
        placeholder={tr('مثلاً: نمکش را کمتر کن', 'e.g. use less salt')}
        onChange={(event) => setNote(event.target.value)}
        onBlur={() => {
          const next = note.trim() || null
          if (next !== saved) onSave(next)
        }}
      />
    </label>
  )
}
