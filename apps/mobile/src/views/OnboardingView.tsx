/*
 * First run after sign-up: a short tour, then household, diets and the first
 * pantry items. Every step can be skipped; finishing marks the account onboarded.
 */
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { writeJson } from '../lib/api'
import { householdKeys, type Household } from '../lib/household'
import { useCatalogAll } from '../lib/queries'
import { usePantryActions } from '../lib/pantry'
import { loadPrefs, savePrefs, type Diet } from '../prefs'
import { Button, Status, FloatField } from '../components/ui'
import { NumberStepper } from '../components/controls'

const slides = [
  { title: 'آشپزخانه در جیبت', body: 'موجودی یخچال، کابینت و فریزر یک جا؛ با تاریخ انقضا و هشدار کمبود.' },
  { title: 'از موجودی به غذا', body: 'دستورهایی که با همین مواد پخته میشوند، و کسر خودکار بعد از پخت.' },
  { title: 'خرید هوشمند', body: 'فهرست خرید از کمبودها و برنامهٔ هفته، با مقایسهٔ قیمت فروشگاهها.' },
  { title: 'با خانواده', body: 'اعضای خانوار همان موجودی و فهرست را میبینند و تغییرها فوراً میرسند.' },
]

const dietOptions: { id: Diet; label: string }[] = [
  { id: 'vegetarian', label: 'گیاهخوار' },
  { id: 'vegan', label: 'وگان' },
  { id: 'gluten', label: 'بدون گلوتن' },
  { id: 'lactose', label: 'بدون لاکتوز' },
  { id: 'nuts', label: 'بدون آجیل' },
  { id: 'halal', label: 'حلال' },
]

/** Staples offered on the last step when the catalog has them. */
const STAPLES = ['برنج', 'تخم مرغ', 'شیر', 'پیاز', 'گوجه', 'نان', 'ماست', 'روغن']

type Step = 'intro' | 'household' | 'diets' | 'items'

export function OnboardingView({ who, onDone }: { who: string; onDone: () => void }) {
  const [step, setStep] = useState<Step>('intro')
  const [slide, setSlide] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function finish() {
    savePrefs({ ...loadPrefs(), onboarded: true })
    onDone()
  }

  return (
    <div className="screen onboarding" data-step={step}>
      <div className="onboarding-progress" aria-hidden="true">
        {(['intro', 'household', 'diets', 'items'] as Step[]).map((id) => (
          <i key={id} className={id === step ? 'on' : undefined} />
        ))}
      </div>
      {error ? <Status>{error}</Status> : null}

      {step === 'intro' ? (
        <section className="onboarding-card">
          <p className="quiet">{slide === 0 ? `سلام ${who}` : `${slide + 1} از ${slides.length}`}</p>
          <h1>{slides[slide].title}</h1>
          <p>{slides[slide].body}</p>
          <div className="onboarding-actions">
            <Button tone="plain" onClick={() => setStep('household')}>
              رد شدن
            </Button>
            <Button
              onClick={() => (slide < slides.length - 1 ? setSlide(slide + 1) : setStep('household'))}
            >
              {slide < slides.length - 1 ? 'بعدی' : 'شروع'}
            </Button>
          </div>
        </section>
      ) : null}

      {step === 'household' ? (
        <HouseholdStep
          busy={busy}
          onRun={async (work) => {
            setError('')
            setBusy(true)
            try {
              await work()
              setStep('diets')
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : 'انجام نشد.')
            } finally {
              setBusy(false)
            }
          }}
          onSkip={() => setStep('diets')}
        />
      ) : null}

      {step === 'diets' ? <DietStep onNext={() => setStep('items')} /> : null}

      {step === 'items' ? <ItemsStep onError={setError} onDone={finish} /> : null}
    </div>
  )
}

function HouseholdStep({
  busy,
  onRun,
  onSkip,
}: {
  busy: boolean
  onRun: (work: () => Promise<void>) => void
  onSkip: () => void
}) {
  const client = useQueryClient()
  const [name, setName] = useState('خانهٔ ما')
  const [code, setCode] = useState('')
  const store = (household: Household) => {
    client.setQueryData(householdKeys.mine, household)
  }

  return (
    <section className="onboarding-card">
      <h1>خانوار</h1>
      <p>یک خانوار بساز یا با کد دعوت به خانوار دیگری بپیوند.</p>
      <form
        className="setting-form"
        onSubmit={(event) => {
          event.preventDefault()
          onRun(async () => store(await writeJson<Household>('/api/household', { name: name.trim() })))
        }}
      >
        <FloatField label="نام خانوار" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} />
        <Button block type="submit" disabled={busy}>
          ساختن خانوار
        </Button>
      </form>
      <form
        className="setting-form"
        onSubmit={(event) => {
          event.preventDefault()
          onRun(async () => store(await writeJson<Household>('/api/household/join', { code: code.trim() })))
        }}
      >
        <FloatField label="کد دعوت" value={code} onChange={(event) => setCode(event.target.value)} dir="ltr" minLength={4} required />
        <Button tone="ghost" block type="submit" disabled={busy}>
          پیوستن
        </Button>
      </form>
      <Button tone="plain" block onClick={onSkip}>
        بعداً
      </Button>
    </section>
  )
}

function DietStep({ onNext }: { onNext: () => void }) {
  const [diets, setDiets] = useState<Diet[]>(() => loadPrefs().diets)
  const toggle = (diet: Diet) =>
    setDiets((now) => (now.includes(diet) ? now.filter((item) => item !== diet) : [...now, diet]))

  return (
    <section className="onboarding-card">
      <h1>رژیم و حساسیتها</h1>
      <p>دستورها و پیشنهادهای دستیار بر همین اساس فیلتر میشوند. بعداً هم در تنظیمات عوض میشود.</p>
      <div className="choice" role="group" aria-label="رژیم و حساسیتها">
        {dietOptions.map((diet) => (
          <button key={diet.id} type="button" role="checkbox" aria-checked={diets.includes(diet.id)} onClick={() => toggle(diet.id)}>
            {diet.label}
          </button>
        ))}
      </div>
      <Button
        block
        onClick={() => {
          savePrefs({ ...loadPrefs(), diets })
          onNext()
        }}
      >
        ادامه
      </Button>
    </section>
  )
}

function ItemsStep({ onError, onDone }: { onError: (text: string) => void; onDone: () => void }) {
  const catalog = useCatalogAll().data ?? []
  const { restock } = usePantryActions()
  const [counts, setCounts] = useState<Record<number, number>>({})
  const [busy, setBusy] = useState(false)
  const staples = STAPLES.flatMap((name) => catalog.filter((item) => item.name_fa === name).slice(0, 1))
  const chosen = Object.entries(counts).filter(([, qty]) => qty > 0)

  async function save() {
    onError('')
    setBusy(true)
    try {
      const location = loadPrefs().defaultLocation
      for (const [id, qty] of chosen) {
        await restock.mutateAsync({ ingredientId: Number(id), qty: String(qty), locationId: location || undefined })
      }
      onDone()
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : 'اقلام ذخیره نشدند.')
      setBusy(false)
    }
  }

  return (
    <section className="onboarding-card">
      <h1>اولین اقلام</h1>
      <p>چند قلم پرمصرف را همین حالا اضافه کن؛ بقیه را با عکس رسید یا بارکد.</p>
      <ul className="onboarding-items">
        {staples.map((item) => (
          <li key={item.ingredient_id}>
            <span>{item.name_fa}</span>
            <NumberStepper
              label={item.name_fa}
              value={counts[item.ingredient_id] ?? 0}
              min={0}
              onChange={(qty) => setCounts((now) => ({ ...now, [item.ingredient_id]: qty }))}
            />
          </li>
        ))}
      </ul>
      <Button block disabled={busy} onClick={() => (chosen.length ? void save() : onDone())}>
        {busy ? 'در حال ذخیره' : chosen.length ? 'افزودن و ورود' : 'ورود به آشپزخانه'}
      </Button>
    </section>
  )
}
