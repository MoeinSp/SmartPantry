import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { localDigits, toman } from '../lib/format'
import { IconBag, IconChevronLeft, IconChevronRight, IconMove, IconPlus, IconSparkle, IconTrash } from '../lib/icons'
import { BlockHead, Button, Segment, Status } from '../components/ui'
import { Chip, IconButton, NumberStepper, Select } from '../components/controls'
import { BottomSheet } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import { useToast } from '../components/toast'
import { useRecipes } from '../lib/queries'
import {
  addDays,
  addEntry,
  autofillWeek,
  bySlot,
  invalidatePlan,
  isoDay,
  isSlot,
  patchEntry,
  removeEntry,
  saturdayOf,
  slotLabel,
  slots,
  useWeek,
  weekToShopping,
  weekdayLabel,
  type Slot,
} from '../lib/planner'
import type { MealEntry, View } from '../lib/types'
import { loadPrefs } from '../prefs'

type Sheet =
  | { kind: 'add'; day: string; slot: Slot }
  | { kind: 'move'; entry: MealEntry }
  | { kind: 'autofill' }
  | null

const slotOptions = slots.map((slot) => ({ id: slot, label: slotLabel[slot] }))

export function PlannerView({ onOpen }: { onOpen: (view: View) => void }) {
  const client = useQueryClient()
  const toast = useToast()
  const today = isoDay()
  const [start, setStart] = useState(() => saturdayOf(today))
  const [sheet, setSheet] = useState<Sheet>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const weekQuery = useWeek(start)
  const week = weekQuery.data

  async function run<T>(work: () => Promise<T>, done?: (value: T) => void) {
    setBusy(true)
    setError('')
    try {
      const value = await work()
      await invalidatePlan(client)
      done?.(value)
      setSheet(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  function remove(entry: MealEntry) {
    void run(
      () => removeEntry(entry.entry_id),
      () =>
        toast.undoable(`${entry.title} از برنامه برداشته شد`, () => {
          void run(() => addEntry({ day: entry.day, slot: isSlot(entry.slot) ? entry.slot : 'lunch', recipe_id: entry.recipe_id, servings: entry.servings }))
        }),
    )
  }

  function toShopping() {
    void run(
      () => weekToShopping(start),
      (sent) => toast.show({ message: `${toman(sent.added)} قلم به «${sent.list_name}» اضافه شد`, tone: 'good' }),
    )
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>برنامهٔ غذایی</h1>
          <p className="sub">{week ? `${localDigits(week.days[0].jalali)} تا ${localDigits(week.days[6].jalali)}` : 'هفتهٔ شنبه تا جمعه'}</p>
        </div>
        <span className="pl-nav">
          <IconButton icon={IconChevronRight} label="هفتهٔ قبل" onClick={() => setStart(addDays(start, -7))} />
          {start !== saturdayOf(today) ? (
            <button type="button" className="more" onClick={() => setStart(saturdayOf(today))}>
              این هفته
            </button>
          ) : null}
          <IconButton icon={IconChevronLeft} label="هفتهٔ بعد" onClick={() => setStart(addDays(start, 7))} />
        </span>
      </div>

      <div className="sh-actions">
        <Button tone="ghost" onClick={() => setSheet({ kind: 'autofill' })} disabled={busy}>
          <IconSparkle size={15} />
          چیدن خودکار
        </Button>
        <Button tone="accent" onClick={toShopping} disabled={busy || !week || week.meal_count === 0}>
          <IconBag size={15} />
          لیست خرید هفته
        </Button>
        <Button tone="plain" onClick={() => onOpen({ name: 'assistant' })}>
          از دستیار بپرس
        </Button>
      </div>
      {error ? <Status>{error}</Status> : null}

      <QueryState queries={[weekQuery]} rows={4} errorBody="برنامهٔ این هفته را نتوانستیم بخوانیم." />
      {week
        ? week.days.map((day) => {
            const entries = bySlot(day.entries)
            return (
              <section key={day.day} className={`block pl-day${day.day === today ? ' today' : ''}`}>
                <BlockHead title={`${weekdayLabel[day.weekday] ?? ''} · ${localDigits(day.jalali)}`} />
                {entries.length === 0 ? <p className="sub">هنوز چیزی برنامه نشده.</p> : null}
                <ul className="panel pl-entries">
                  {entries.map((entry) => (
                    <li key={entry.entry_id}>
                      <button type="button" className="pl-title" onClick={() => onOpen({ name: 'recipe', id: entry.recipe_id })}>
                        <Chip>{isSlot(entry.slot) ? slotLabel[entry.slot] : entry.slot}</Chip>
                        <strong>{entry.title}</strong>
                        <small>{toman(entry.servings)} نفر{entry.minutes ? ` · ${toman(entry.minutes)} دقیقه` : ''}</small>
                      </button>
                      <IconButton icon={IconMove} label={`جابهجا کردن ${entry.title}`} onClick={() => setSheet({ kind: 'move', entry })} />
                      <IconButton icon={IconTrash} label={`برداشتن ${entry.title}`} onClick={() => remove(entry)} />
                    </li>
                  ))}
                </ul>
                <button type="button" className="text-action pl-add" onClick={() => setSheet({ kind: 'add', day: day.day, slot: 'lunch' })}>
                  <IconPlus size={14} />
                  افزودن وعده
                </button>
              </section>
            )
          })
        : null}

      {sheet?.kind === 'add' ? (
        <AddSheet
          day={sheet.day}
          slot={sheet.slot}
          busy={busy}
          onClose={() => setSheet(null)}
          onAdd={(draft) => void run(() => addEntry(draft))}
        />
      ) : null}
      {sheet?.kind === 'move' && week ? (
        <MoveSheet
          entry={sheet.entry}
          days={week.days.map((day) => ({ value: day.day, label: `${weekdayLabel[day.weekday] ?? ''} ${localDigits(day.jalali)}` }))}
          busy={busy}
          onClose={() => setSheet(null)}
          onMove={(patch) => void run(() => patchEntry(sheet.entry.entry_id, patch))}
        />
      ) : null}
      {sheet?.kind === 'autofill' ? (
        <AutofillSheet
          busy={busy}
          onClose={() => setSheet(null)}
          onFill={(chosen, servings) =>
            void run(
              () => autofillWeek(start, chosen, servings),
              (filled) => toast.show({ message: `برنامه ${toman(filled.meal_count)} وعده دارد`, tone: 'good' }),
            )
          }
        />
      ) : null}
    </>
  )
}

function AddSheet({
  day,
  slot: initial,
  busy,
  onClose,
  onAdd,
}: {
  day: string
  slot: Slot
  busy: boolean
  onClose: () => void
  onAdd: (draft: { day: string; slot: Slot; recipe_id: number; servings: number }) => void
}) {
  const recipesQuery = useRecipes()
  const recipes = recipesQuery.data ?? []
  const [slot, setSlot] = useState<Slot>(initial)
  const [servings, setServings] = useState(() => loadPrefs().defaultServings)
  const [recipeId, setRecipeId] = useState<number | null>(null)
  const chosen = recipeId ?? recipes[0]?.recipe_id ?? null
  return (
    <BottomSheet open onClose={onClose} title="افزودن وعده">
      <Segment value={slot} options={slotOptions} onChange={setSlot} label="وعده" />
      <QueryState queries={[recipesQuery]} rows={1} errorBody="دستورها را نتوانستیم بخوانیم." />
      {recipes.length ? (
        <Select
          label="دستور"
          value={chosen === null ? '' : String(chosen)}
          onChange={(event) => setRecipeId(Number(event.target.value))}
          options={recipes.map((recipe) => ({ value: String(recipe.recipe_id), label: recipe.title }))}
        />
      ) : null}
      <NumberStepper value={servings} onChange={setServings} label="نفر" min={1} max={50} unit="نفر" />
      <Button tone="accent" block disabled={busy || chosen === null} onClick={() => chosen !== null && onAdd({ day, slot, recipe_id: chosen, servings })}>
        افزودن
      </Button>
    </BottomSheet>
  )
}

function MoveSheet({
  entry,
  days,
  busy,
  onClose,
  onMove,
}: {
  entry: MealEntry
  days: { value: string; label: string }[]
  busy: boolean
  onClose: () => void
  onMove: (patch: { day: string; slot: Slot; servings: number }) => void
}) {
  const [day, setDay] = useState(entry.day)
  const [slot, setSlot] = useState<Slot>(isSlot(entry.slot) ? entry.slot : 'lunch')
  const [servings, setServings] = useState(entry.servings)
  return (
    <BottomSheet open onClose={onClose} title={`جابهجایی ${entry.title}`}>
      <Select label="روز" value={day} onChange={(event) => setDay(event.target.value)} options={days} />
      <Segment value={slot} options={slotOptions} onChange={setSlot} label="وعده" />
      <NumberStepper value={servings} onChange={setServings} label="نفر" min={1} max={50} unit="نفر" />
      <Button tone="accent" block disabled={busy} onClick={() => onMove({ day, slot, servings })}>
        ذخیره
      </Button>
    </BottomSheet>
  )
}

function AutofillSheet({
  busy,
  onClose,
  onFill,
}: {
  busy: boolean
  onClose: () => void
  onFill: (chosen: Slot[], servings: number) => void
}) {
  const [chosen, setChosen] = useState<Slot[]>(['lunch', 'dinner'])
  const [servings, setServings] = useState(() => loadPrefs().defaultServings)
  const toggle = (slot: Slot) =>
    setChosen((current) => (current.includes(slot) ? current.filter((item) => item !== slot) : [...current, slot]))
  return (
    <BottomSheet open onClose={onClose} title="چیدن خودکار هفته">
      <p className="sub">وعدههای خالی با دستورهایی پر میشوند که با موجودیات جور است. وعدههای فعلی دستنخورده میمانند.</p>
      <div className="pl-slots" role="group" aria-label="وعدهها">
        {slots.map((slot) => (
          <button key={slot} type="button" aria-pressed={chosen.includes(slot)} onClick={() => toggle(slot)}>
            {slotLabel[slot]}
          </button>
        ))}
      </div>
      <NumberStepper value={servings} onChange={setServings} label="نفر" min={1} max={50} unit="نفر" />
      <Button tone="accent" block disabled={busy || chosen.length === 0} onClick={() => onFill(chosen, servings)}>
        بچین
      </Button>
    </BottomSheet>
  )
}
