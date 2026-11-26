/* Cooking mode: one step at a time, big type, several timers at once and the screen kept awake. */
import { useEffect, useState } from 'react'
import { localDigits, toman, unitLabel } from '../lib/format'
import { IconCheck, IconChevronLeft, IconChevronRight, IconPause, IconPlay, IconReset, IconTimer } from '../lib/icons'
import { Button } from '../components/ui'
import { usePrefs } from '../prefs'
import { QueryState } from '../components/QueryState'
import { clock, useRecipeAt } from '../lib/recipes'
import { leftOf, useTimers, type Timer } from '../lib/timers'
import type { View } from '../lib/types'
import { tr } from '../lib/i18n'

type WakeLock = { release: () => Promise<void> }
type WakeNavigator = Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLock> } }

/** Keeps the screen on while cooking, where the browser allows it. */
function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let lock: WakeLock | null = null
    let alive = true
    const ask = () => {
      const wake = (navigator as WakeNavigator).wakeLock
      if (!wake || document.visibilityState !== 'visible') return
      wake
        .request('screen')
        .then((got) => {
          if (alive) lock = got
          else void got.release()
        })
        .catch(() => undefined)
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', ask)
      void lock?.release().catch(() => undefined)
    }
  }, [enabled])
}

export function CookingView({ id, servings, onOpen }: { id: number; servings?: number; onOpen: (view: View) => void }) {
  const recipeQuery = useRecipeAt(id, servings)
  const recipe = recipeQuery.data ?? null
  const [index, setIndex] = useState(-1)
  const clockwork = useTimers()
  useWakeLock(usePrefs().keepAwake)

  const steps = recipe?.steps ?? []
  const step = index >= 0 ? steps[index] : undefined
  const last = index === steps.length - 1
  // Timers of other steps that are running, paused part-way or finished, shown on every step.
  const others = Object.entries(clockwork.timers)
    .map(([key, timer]) => ({ at: Number(key), timer }))
    .filter(({ at }) => at !== index)
    .sort((a, b) => leftOf(a.timer, clockwork.now) - leftOf(b.timer, clockwork.now))

  return (
    <div className="cook-mode">
      <QueryState queries={[recipeQuery]} rows={3} errorBody={tr('این دستور را نتوانستیم بخوانیم.', "Couldn't load this recipe.")} />

      {recipe ? (
        <>
          <header className="cm-head">
            <span className="sub">{index < 0
                ? tr(`مواد برای ${toman(recipe.servings)} نفر`, `Ingredients for ${toman(recipe.servings)}`)
                : tr(`گام ${toman(index + 1)} از ${toman(steps.length)}`, `Step ${toman(index + 1)} of ${toman(steps.length)}`)}</span>
            <h1>{recipe.title}</h1>
            <span className="cm-progress" aria-hidden="true">
              <i style={{ width: `${steps.length ? ((index + 1) / steps.length) * 100 : 0}%` }} />
            </span>
          </header>

          {others.length > 0 ? (
            <ul className="cm-running" aria-label={tr('تایمرهای دیگر', 'Other timers')}>
              {others.map(({ at, timer }) => {
                const left = leftOf(timer, clockwork.now)
                return (
                  <li key={at}>
                    <button
                      type="button"
                      className="cm-chip"
                      data-done={left === 0 || undefined}
                      data-paused={(timer.endsAt === null && left > 0) || undefined}
                      onClick={() => setIndex(at)}
                    >
                      <IconTimer size={14} /> {tr('گام', 'Step')} {toman(at + 1)} ·{' '}
                      <output>{left === 0 ? tr('تمام', 'Done') : localDigits(clock(left))}</output>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : null}

          {index < 0 ? (
            <ul className="cm-mise">
              {recipe.items.map((item) => (
                <li key={item.ingredient_id} data-optional={item.is_optional || undefined}>
                  <strong>{item.name_fa}</strong>
                  <span>
                    {toman(item.required_qty)} {unitLabel[item.unit] ?? item.unit}
                    {item.is_optional ? tr(' · اختیاری', ' · optional') : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : step ? (
            <section className="cm-step" aria-live="polite">
              <p>{step.body}</p>
              {step.timer_sec ? (
                <StepTimer
                  total={step.timer_sec}
                  timer={clockwork.timers[index]}
                  now={clockwork.now}
                  onStart={() => clockwork.start(index, step.timer_sec ?? 0)}
                  onPause={() => clockwork.pause(index)}
                  onReset={() => clockwork.reset(index)}
                />
              ) : null}
            </section>
          ) : null}

          <nav className="cm-nav">
            <Button tone="ghost" disabled={index < 0} onClick={() => setIndex((value) => value - 1)}>
              <IconChevronRight size={18} /> {tr('قبلی', 'Previous')}
            </Button>
            {last ? (
              <Button tone="accent" onClick={() => onOpen({ name: 'recipe', id })}>
                <IconCheck size={18} /> {tr('تمام شد', 'Finished')}
              </Button>
            ) : (
              <Button tone="accent" disabled={steps.length === 0} onClick={() => setIndex((value) => value + 1)}>
                {index < 0 ? tr('شروع', 'Start') : tr('بعدی', 'Next')} <IconChevronLeft size={18} />
              </Button>
            )}
          </nav>
        </>
      ) : null}
    </div>
  )
}

function StepTimer({
  total,
  timer,
  now,
  onStart,
  onPause,
  onReset,
}: {
  total: number
  timer: Timer | undefined
  now: number
  onStart: () => void
  onPause: () => void
  onReset: () => void
}) {
  const left = timer ? leftOf(timer, now) : total
  const running = timer?.endsAt != null
  const done = timer !== undefined && left === 0
  return (
    <div className="cm-timer" data-done={done || undefined}>
      <IconTimer size={20} />
      <output>{localDigits(clock(left))}</output>
      {running ? (
        <Button tone="ghost" onClick={onPause}>
          <IconPause size={16} /> {tr('مکث', 'Pause')}
        </Button>
      ) : (
        <Button tone="accent" onClick={onStart}>
          <IconPlay size={16} /> {left < total && left > 0 ? tr('ادامه', 'Resume') : tr('شروع', 'Start')}
        </Button>
      )}
      <button type="button" className="icon-btn" data-size="sm" aria-label={tr('از اول', 'Restart')} onClick={onReset}>
        <IconReset size={16} />
      </button>
    </div>
  )
}
