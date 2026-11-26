import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { writeJson } from '../lib/api'
import { fetchMe, keys, type Me } from '../lib/queries'
import { installedVersion } from '../update'
import {
  accents,
  savePrefs,
  usePrefs,
  type AccentChoice,
  type CalendarChoice,
  type Channel,
  type ConsumeOrder,
  type Currency,
  type Density,
  type Detail,
  type Diet,
  type DigitStyle,
  type Language,
  type MotionChoice,
  type Prefs,
  type ThemeChoice,
  type TypeScale,
} from '../prefs'
import { NumberStepper, Select } from '../components/controls'
import { useLocations } from '../lib/pantry'

const dietOptions: { id: Diet; label: string }[] = [
  { id: 'vegetarian', label: 'گیاهخوار' },
  { id: 'vegan', label: 'وگان' },
  { id: 'gluten', label: 'بدون گلوتن' },
  { id: 'lactose', label: 'بدون لاکتوز' },
  { id: 'nuts', label: 'بدون آجیل' },
  { id: 'halal', label: 'حلال' },
]
import {
  IconDownload,
  IconGear,
  IconLeaf,
  IconLogout,
  IconPalette,
  IconRefresh,
  IconType,
} from '../lib/icons'
import { Choice, Swatches, Toggle, Status, Button, FloatField } from '../components/ui'

const swatchDemo: Record<AccentChoice, string> = {
  pomegranate: 'linear-gradient(160deg, #e0664a, #8c2a16)',
  basil: 'linear-gradient(160deg, #63b17f, #1f4a30)',
  saffron: 'linear-gradient(160deg, #e8b93f, #8a5f05)',
  plum: 'linear-gradient(160deg, #bb77a6, #562247)',
}

export function SettingsView({
  who,
  onRename,
  onLogout,
  onOpenGallery,
  onOpenHousehold,
  onAskUpdate,
}: {
  who: string
  onRename: (name: string) => void
  onLogout: () => void
  onOpenGallery: () => void
  onOpenHousehold?: () => void
  onAskUpdate: () => Promise<string>
}) {
  const prefs = usePrefs()
  const [name, setName] = useState(who)
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [version, setVersion] = useState('1.2')
  const [checking, setChecking] = useState(false)

  const client = useQueryClient()
  const meQuery = useQuery({ queryKey: keys.me, queryFn: fetchMe })
  const email = meQuery.data?.email ?? ''
  // Seed the editable name once the account arrives (React's "adjust state on prop change" pattern).
  const [seededFrom, setSeededFrom] = useState<Me | undefined>(undefined)
  if (meQuery.data && meQuery.data !== seededFrom) {
    setSeededFrom(meQuery.data)
    setName(meQuery.data.display_name)
  }
  const [reportedFailure, setReportedFailure] = useState(false)
  if (meQuery.isError && !meQuery.data && !reportedFailure) {
    setReportedFailure(true)
    setError('حساب خوانده نشد.')
  }

  useEffect(() => {
    let active = true
    void installedVersion().then((value) => {
      if (active) setVersion(value)
    })
    return () => {
      active = false
    }
  }, [])

  function patch(partial: Partial<Prefs>) {
    savePrefs({ ...prefs, ...partial })
  }

  const locations = useLocations().data ?? []

  function toggleDiet(diet: Diet) {
    const diets = prefs.diets.includes(diet) ? prefs.diets.filter((item) => item !== diet) : [...prefs.diets, diet]
    patch({ diets })
  }

  async function saveName(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNote('')
    try {
      const me = await writeJson<{ display_name: string }>('/api/identity/me', { display_name: name }, 'PATCH')
      client.setQueryData<Me>(keys.me, (old) => (old ? { ...old, display_name: me.display_name } : old))
      onRename(me.display_name)
      setNote('نام ذخیره شد.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'نام ذخیره نشد.')
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNote('')
    try {
      await writeJson('/api/identity/password', { current_password: currentPassword, new_password: nextPassword })
      setCurrentPassword('')
      setNextPassword('')
      setNote('رمز عوض شد.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'رمز عوض نشد.')
    }
  }

  return (
    <div className="settings">
      <div className="user-card">
        <span className="avatar" aria-hidden="true">
          {who.trim().slice(0, 1) || '؟'}
        </span>
        <span className="hello">
          <span>آشپزخانهٔ من</span>
          <strong>{who}</strong>
        </span>
      </div>

      {error ? <Status>{error}</Status> : null}
      {note ? <p className="ok-note">{note}</p> : null}

      <section className="setting-group">
        <h2>
          <IconLeaf size={13} /> حساب
        </h2>
        <form className="card setting-form" onSubmit={saveName}>
          <FloatField label="نام نمایشی" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} />
          <Button tone="ghost" block type="submit">
            ذخیرهٔ نام
          </Button>
        </form>
        <form className="card setting-form" onSubmit={savePassword}>
          <p className="quiet" dir="ltr">
            {email}
          </p>
          <FloatField label="رمز فعلی" value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              type="password"
              autoComplete="current-password"
              dir="ltr"
              required />
          <FloatField label="رمز تازه" value={nextPassword}
              onChange={(event) => setNextPassword(event.target.value)}
              type="password"
              autoComplete="new-password"
              dir="ltr"
              minLength={8}
              required />
          <Button tone="ghost" block type="submit">
            عوض کردن رمز
          </Button>
        </form>
      </section>

      {onOpenHousehold ? (
        <section className="setting-group">
          <h2>
            <IconLeaf size={13} /> خانوار
          </h2>
          <Button tone="ghost" block onClick={onOpenHousehold}>
            اعضا، دعوت و فعالیت خانوار
          </Button>
        </section>
      ) : null}

      <section className="setting-group">
        <h2>
          <IconPalette size={13} /> ظاهر
        </h2>
        <div className="card setting-form">
          <p className="quiet">تم</p>
          <Choice<ThemeChoice>
            value={prefs.theme}
            label="تم"
            onChange={(theme) => patch({ theme })}
            options={[
              { id: 'light', label: 'روشن' },
              { id: 'dark', label: 'تیره' },
              { id: 'system', label: 'سیستم' },
            ]}
          />
          <p className="quiet">رنگ اصلی</p>
          <Swatches<AccentChoice>
            value={prefs.accent}
            label="رنگ اصلی"
            onChange={(accent) => patch({ accent })}
            options={accents.map((accent) => ({ ...accent, demo: swatchDemo[accent.id] }))}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconType size={13} /> خوانایی
        </h2>
        <div className="card setting-form">
          <p className="quiet">اندازهٔ نوشته</p>
          <Choice<TypeScale>
            value={prefs.scale}
            label="اندازهٔ نوشته"
            onChange={(scale) => patch({ scale })}
            options={[
              { id: 'normal', label: 'معمولی' },
              { id: 'large', label: 'درشت' },
              { id: 'huge', label: 'خیلی درشت' },
            ]}
          />
          <p className="quiet">فاصله‌ها</p>
          <Choice<Density>
            value={prefs.density}
            label="فاصله‌ها"
            onChange={(density) => patch({ density })}
            options={[
              { id: 'comfortable', label: 'باز' },
              { id: 'compact', label: 'جمع' },
            ]}
          />
          <p className="quiet">رقم‌ها</p>
          <Choice<DigitStyle>
            value={prefs.digits}
            label="رقم‌ها"
            onChange={(digits) => patch({ digits })}
            options={[
              { id: 'fa', label: '۱ ۲ ۳' },
              { id: 'latn', label: '1 2 3' },
            ]}
          />
          <p className="quiet">حرکت</p>
          <Choice<MotionChoice>
            value={prefs.motion}
            label="حرکت"
            onChange={(motion) => patch({ motion })}
            options={[
              { id: 'full', label: 'روان' },
              { id: 'reduce', label: 'ثابت' },
            ]}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconGear size={13} /> آشپزخانه
        </h2>
        <div className="card setting-form" style={{ paddingBlock: 2 }}>
          <Toggle
            on={prefs.confirmCook}
            label="تأیید دوبارهٔ پخت"
            hint="دکمهٔ پخت یک بار دیگر می‌پرسد."
            onChange={(confirmCook) => patch({ confirmCook })}
          />
          <Toggle
            on={prefs.showLowStock}
            label="قلم‌های زیر آستانه"
            hint="در خانه و یخچال نشان داده می‌شوند."
            onChange={(showLowStock) => patch({ showLowStock })}
          />
          <Toggle
            on={prefs.showPrices}
            label="قیمت سبد"
            hint="مبلغ فروشگاه‌ها در خرید دیده می‌شود."
            onChange={(showPrices) => patch({ showPrices })}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconType size={13} /> زبان و منطقه
        </h2>
        <div className="card setting-form">
          <p className="quiet">زبان</p>
          <Choice<Language>
            value={prefs.language}
            label="زبان"
            onChange={(language) => patch({ language })}
            options={[
              { id: 'fa', label: 'فارسی' },
              { id: 'en', label: 'English' },
            ]}
          />
          <p className="quiet">تقویم</p>
          <Choice<CalendarChoice>
            value={prefs.calendar}
            label="تقویم"
            onChange={(calendar) => patch({ calendar })}
            options={[
              { id: 'shamsi', label: 'شمسی' },
              { id: 'gregorian', label: 'میلادی' },
            ]}
          />
          <p className="quiet">واحد پول</p>
          <Choice<Currency>
            value={prefs.currency}
            label="واحد پول"
            onChange={(currency) => patch({ currency })}
            options={[
              { id: 'toman', label: 'تومان' },
              { id: 'rial', label: 'ریال' },
            ]}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconLeaf size={13} /> انبار
        </h2>
        <div className="card setting-form">
          <Select
            label="محل پیشفرض قلم تازه"
            value={String(prefs.defaultLocation)}
            onChange={(event) => patch({ defaultLocation: Number(event.target.value) })}
            options={[
              { value: '0', label: 'خودکار' },
              ...locations.map((loc) => ({ value: String(loc.location_id), label: loc.name })),
            ]}
          />
          <p className="quiet">هشدار انقضا از چند روز قبل</p>
          <NumberStepper
            label="روزهای هشدار انقضا"
            value={prefs.expiryWarnDays}
            min={0}
            max={14}
            unit="روز"
            onChange={(expiryWarnDays) => patch({ expiryWarnDays })}
          />
          <p className="quiet">ترتیب مصرف</p>
          <Choice<ConsumeOrder>
            value={prefs.consumeOrder}
            label="ترتیب مصرف"
            onChange={(consumeOrder) => patch({ consumeOrder })}
            options={[
              { id: 'fefo', label: 'اول آنچه زودتر منقضی میشود' },
              { id: 'manual', label: 'دستی' },
            ]}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconGear size={13} /> پخت
        </h2>
        <div className="card setting-form">
          <p className="quiet">تعداد نفرات پیشفرض</p>
          <NumberStepper
            label="نفرات پیشفرض"
            value={prefs.defaultServings}
            min={1}
            max={20}
            unit="نفر"
            onChange={(defaultServings) => patch({ defaultServings })}
          />
          <Toggle
            on={prefs.keepAwake}
            label="صفحه روشن بماند"
            hint="هنگام دنبال کردن دستور پخت صفحه خاموش نمیشود."
            onChange={(keepAwake) => patch({ keepAwake })}
          />
          <p className="quiet">رژیم و محدودیتها</p>
          <div className="choice" role="group" aria-label="رژیم و محدودیتها">
            {dietOptions.map((diet) => (
              <button
                key={diet.id}
                type="button"
                role="checkbox"
                aria-checked={prefs.diets.includes(diet.id)}
                onClick={() => toggleDiet(diet.id)}
              >
                {diet.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconGear size={13} /> اعلانها
        </h2>
        <div className="card setting-form" style={{ paddingBlock: 2 }}>
          <Toggle
            on={prefs.notifyExpiry}
            label="انقضای نزدیک"
            hint="وقتی قلمی به پایان تاریخش نزدیک میشود."
            onChange={(notifyExpiry) => patch({ notifyExpiry })}
          />
          <Toggle
            on={prefs.notifyShopping}
            label="فهرست خرید"
            hint="وقتی قلمی زیر آستانه میرود یا فهرست عوض میشود."
            onChange={(notifyShopping) => patch({ notifyShopping })}
          />
          <Toggle
            on={prefs.notifyHousehold}
            label="فعالیت خانوار"
            hint="تغییراتی که اعضای دیگر میدهند."
            onChange={(notifyHousehold) => patch({ notifyHousehold })}
          />
          <Toggle
            on={prefs.notifyWeekly}
            label="خلاصهٔ هفتگی"
            hint="مصرف، دورریز و برنامهٔ هفتهٔ بعد."
            onChange={(notifyWeekly) => patch({ notifyWeekly })}
          />
          <div className="filter-row">
            <label className="field">
              <span>ساعت سکوت از</span>
              <input
                type="time"
                dir="ltr"
                value={prefs.quietFrom}
                onChange={(event) => patch({ quietFrom: event.target.value })}
              />
            </label>
            <label className="field">
              <span>تا</span>
              <input
                type="time"
                dir="ltr"
                value={prefs.quietTo}
                onChange={(event) => patch({ quietTo: event.target.value })}
              />
            </label>
          </div>
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconLeaf size={13} /> دستیار
        </h2>
        <div className="card setting-form">
          <Toggle
            on={prefs.assistantOn}
            label="دستیار آشپزی"
            hint="میانبر و گفتگوی دستیار در برنامه."
            onChange={(assistantOn) => patch({ assistantOn })}
          />
          <p className="quiet">جزئیات پاسخ</p>
          <Choice<Detail>
            value={prefs.assistantDetail}
            label="جزئیات پاسخ"
            onChange={(assistantDetail) => patch({ assistantDetail })}
            options={[
              { id: 'short', label: 'کوتاه' },
              { id: 'full', label: 'کامل' },
            ]}
          />
          <Toggle
            on={prefs.assistantConfirm}
            label="تأیید هر تغییر"
            hint="تغییری که دستیار پیشنهاد میدهد تا تأیید شما اعمال نمیشود."
            onChange={(assistantConfirm) => patch({ assistantConfirm })}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconRefresh size={13} /> برنامه
        </h2>
        <div className="card setting-form">
          <p className="quiet">کانال بهروزرسانی</p>
          <Choice<Channel>
            value={prefs.channel}
            label="کانال بهروزرسانی"
            onChange={(channel) => patch({ channel })}
            options={[
              { id: 'stable', label: 'پایدار' },
              { id: 'beta', label: 'آزمایشی' },
            ]}
          />
        </div>
        <div className="version-row">
          <span>نسخهٔ نصب‌شده</span>
          <b>{version}</b>
        </div>
        <Button tone="ghost" block
          disabled={checking}
          onClick={() => {
            setChecking(true)
            setError('')
            setNote('')
            void onAskUpdate()
              .then((message) => {
                if (message) setNote(message)
              })
              .catch(() => setError('بررسی نسخه انجام نشد.'))
              .finally(() => setChecking(false))
          }}
        >
          <IconDownload size={16} />
          {checking ? 'در حال بررسی' : 'بررسی به‌روزرسانی'}
        </Button>
        <Button tone="plain" block onClick={onOpenGallery}>
          <IconPalette size={16} />
          نمونهٔ اجزای طراحی
        </Button>
        <button type="button" className="logout" onClick={onLogout}>
          <IconLogout size={17} />
          خروج از حساب
        </button>
      </section>
    </div>
  )
}