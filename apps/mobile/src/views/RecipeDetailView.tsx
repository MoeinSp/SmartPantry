import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { sendOrQueue } from '../lib/outbox'
import { invalidateKitchen, useRecipe } from '../lib/queries'
import { tap } from '../lib/native'
import { useToast } from '../components/toast'
import { difficultyLabel, toman, unitLabel } from '../lib/format'
import { IconAlert, IconCheck, IconFlame, IconLeaf } from '../lib/icons'
import { BlockHead, Ring, Status, Button } from '../components/ui'
import { QueryState } from '../components/QueryState'
import { loadPrefs } from '../prefs'
import type { RecipeItem, View } from '../lib/types'

function hasEnough(item: RecipeItem): boolean {
  return Number(item.on_hand_qty) >= Number(item.required_qty)
}

function fillOf(item: RecipeItem): number {
  const required = Number(item.required_qty)
  if (!Number.isFinite(required) || required <= 0) return 100
  return Math.max(6, Math.min(100, (Number(item.on_hand_qty) / required) * 100))
}

/** روش پخت را به گام‌های مستقل می‌شکند. */
function steps(text: string): string[] {
  return text
    .split(/(?<=[.۔؛])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
}

export function RecipeDetailView({ id, onOpen }: { id: number; onOpen: (view: View) => void }) {
  const recipeQuery = useRecipe(id)
  const recipe = recipeQuery.data ?? null
  const client = useQueryClient()
  const toast = useToast()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [armed, setArmed] = useState(false)

  const missing = recipe?.items.filter((item) => !item.is_optional && !hasEnough(item)) ?? []
  const needed = recipe?.items.filter((item) => !item.is_optional) ?? []
  const canCook = recipe !== null && missing.length === 0 && needed.length > 0
  const method = recipe ? steps(recipe.instructions) : []

  function cook() {
    if (!recipe || !canCook || pending) return
    if (loadPrefs().confirmCook && !armed) {
      setArmed(true)
      setError('')
      return
    }
    setError('')
    setPending(true)
    const items = needed.map((item) => ({ ingredient_id: item.ingredient_id, qty: item.required_qty }))
    sendOrQueue('/api/pantry/cooks', { recipe_id: recipe.recipe_id, items }, recipe.title)
      .then((outcome) => {
        if (outcome === 'sent') {
          void invalidateKitchen(client)
          tap('success')
          toast.show({ message: `«${recipe.title}» پخته شد؛ موجودی کم شد.`, tone: 'good' })
        } else {
          toast.show({ message: 'آفلاینی؛ پخت با وصل شدن اینترنت ثبت میشود.', tone: 'warn' })
        }
        onOpen({ name: 'shopping' })
      })
      .catch((caught: unknown) => {
        const message = caught instanceof Error ? caught.message : ''
        setError(message === 'موجودی برای این کسر کافی نیست' ? message : 'موجودی برای این دستور کافی نیست')
        setPending(false)
        setArmed(false)
      })
  }

  return (
    <>
      <QueryState queries={[recipeQuery]} rows={3} errorBody="این دستور را نتوانستیم بخوانیم." />

      {recipe ? (
        <>
          <section className="recipe-hero">
            <div className="rh-title">
              <span className="sub">
                <IconLeaf size={12} /> {toman(recipe.match_percentage)}٪ پوشش مواد
              </span>
              <h1>{recipe.title}</h1>
            </div>
            <div className="row-line">
              <Ring value={recipe.match_percentage} size="lg" />
              <span className="sub">
                {toman(String(recipe.available_items))} از {toman(String(recipe.total_needed))} مادهٔ لازم
                همین حالا در یخچال است.
              </span>
            </div>
          </section>

          <div className="facts">
            <div>
              <span>آماده‌سازی</span>
              <b>{toman(String(recipe.prep_time_min))} دقیقه</b>
            </div>
            <div>
              <span>پخت</span>
              <b>{toman(String(recipe.cook_time_min))} دقیقه</b>
            </div>
            <div>
              <span>سطح</span>
              <b>{difficultyLabel[recipe.difficulty] ?? recipe.difficulty}</b>
            </div>
          </div>

          <section className="block">
            <BlockHead title="روش" />
            {method.length > 1 ? (
              <ol className="steps">
                {method.map((step, index) => (
                  <li key={`${index}-${step.slice(0, 8)}`}>
                    <span className="step-no">{toman(String(index + 1))}</span>
                    <p>{step}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="method">{recipe.instructions}</p>
            )}
          </section>

          <section className="block">
            <BlockHead title="مواد" />
            {missing.length > 0 ? (
              <p className="warn" style={{ marginBottom: 8 }}>
                <IconAlert size={13} /> {toman(String(missing.length))} قلم کم است
              </p>
            ) : (
              <p className="ok-note" style={{ marginBottom: 8 }}>
                <IconCheck size={13} /> همهٔ مواد لازم کافی است
              </p>
            )}
            <ul className="ingredients">
              {recipe.items.map((item) => {
                const state = item.is_optional ? 'optional' : hasEnough(item) ? 'ok' : 'short'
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
                      لازم {toman(item.required_qty)} {unitLabel[item.unit]} · موجود {toman(item.on_hand_qty)}{' '}
                      {unitLabel[item.unit]}
                    </small>
                  </li>
                )
              })}
            </ul>
          </section>

          {error ? <Status>{error}</Status> : null}

          <div className="block">
            <Button tone="accent" block size="lg"
              disabled={!canCook || pending}
              onClick={cook}>
              <IconFlame size={17} />
              {pending ? 'در حال ثبت' : armed ? 'حتماً بپز' : canCook ? 'با این مقدار بپز' : 'مواد لازم کامل نیست'}
            </Button>
            <p className="cook-note" style={{ marginTop: 10 }}>
              {canCook
                ? 'فقط مواد لازم از یخچال کم می‌شود؛ هرچه زیر آستانه برود خودش به سبد خرید می‌رود.'
                : 'تا مواد لازم به اندازهٔ دستور نباشد، پخت ثبت نمی‌شود.'}
            </p>
          </div>
        </>
      ) : null}
    </>
  )
}