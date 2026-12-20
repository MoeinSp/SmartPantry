import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { writeJson } from '../lib/api'
import { fetchMe, keys, type Me } from '../lib/queries'
import { installedVersion } from '../update'
import {
  accents,
  savePrefs,
  usePrefs,
  type AccentChoice,
  type AppStyle,
  type CalendarChoice,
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
import { tr } from '../lib/i18n'
import { PrivacySheet } from '../components/PrivacySheet'

const dietOptions = (): { id: Diet; label: string }[] => [
  { id: 'vegetarian', label: tr('گیاه‌خوار', 'Vegetarian') },
  { id: 'vegan', label: tr('وگان', 'Vegan') },
  { id: 'gluten', label: tr('بدون گلوتن', 'Gluten-free') },
  { id: 'lactose', label: tr('بدون لاکتوز', 'Lactose-free') },
  { id: 'nuts', label: tr('بدون آجیل', 'Nut-free') },
  { id: 'halal', label: tr('حلال', 'Halal') },
]
import {
  IconGear,
  IconLeaf,
  IconLogout,
  IconPalette,
  IconRefresh,
  IconType,
} from '../lib/icons'
import { Choice, Swatches, Toggle, Status, Button, FloatField } from '../components/ui'
import { Dialog } from '../components/overlays'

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
}: {
  who: string
  onRename: (name: string) => void
  onLogout: () => void
  onOpenGallery: () => void
  onOpenHousehold?: () => void
}) {
  const prefs = usePrefs()
  const [name, setName] = useState(who)
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [version, setVersion] = useState('1.2')

  const client = useQueryClient()
  const navigate = useNavigate()
  const meQuery = useQuery({ queryKey: keys.me, queryFn: fetchMe })
  const email = meQuery.data?.email ?? meQuery.data?.phone ?? ''
  // An account made with a texted code has no password until it sets one.
  const hasPassword = meQuery.data?.has_password !== false
  // Seed the editable name once the account arrives (React's "adjust state on prop change" pattern).
  const [seededFrom, setSeededFrom] = useState<Me | undefined>(undefined)
  if (meQuery.data && meQuery.data !== seededFrom) {
    setSeededFrom(meQuery.data)
    setName(meQuery.data.display_name)
  }
  const [reportedFailure, setReportedFailure] = useState(false)
  if (meQuery.isError && !meQuery.data && !reportedFailure) {
    setReportedFailure(true)
    setError(tr('حساب خوانده نشد.', 'Could not load your account.'))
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
      setNote(tr('نام ذخیره شد.', 'Name saved.'))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : tr('نام ذخیره نشد.', 'Could not save the name.'))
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
      setNote(hasPassword ? tr('رمز عوض شد.', 'Password changed.') : tr('رمز گذاشته شد؛ از این به بعد با شماره و رمز هم می‌توانی وارد شوی.', 'Password set. You can now also sign in with your number and password.'))
      void meQuery.refetch()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : tr('رمز عوض نشد.', 'Could not change the password.'))
    }
  }

  return (
    <div className="settings">
      <div className="user-card">
        <span className="avatar" aria-hidden="true">
          {who.trim().slice(0, 1) || tr('؟', '?')}
        </span>
        <span className="hello">
          <span>{tr('آشپزخانهٔ من', 'My kitchen')}</span>
          <strong>{who}</strong>
        </span>
      </div>

      {error ? <Status>{error}</Status> : null}
      {note ? <p className="ok-note">{note}</p> : null}

      <section className="setting-group">
        <h2>
          <IconLeaf size={13} /> {tr('حساب', 'Account')}
        </h2>
        <form className="card setting-form" onSubmit={saveName}>
          <FloatField label={tr("نام نمایشی", 'Display name')} value={name} onChange={(event) => setName(event.target.value)} required minLength={2} />
          <Button tone="ghost" block type="submit">
            {tr('ذخیرهٔ نام', 'Save name')}
          </Button>
        </form>
        <form className="card setting-form" onSubmit={savePassword}>
          <p className="quiet" dir="ltr">
            {email}
          </p>
          {hasPassword ? (
            <FloatField label={tr("رمز فعلی", 'Current password')} value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              type="password"
              autoComplete="current-password"
              dir="ltr"
              required />
          ) : (
            <p className="quiet">{tr('هنوز رمز نگذاشته‌ای؛ با رمز، بدون پیامک هم وارد می‌شوی.', 'No password yet. With one you can sign in without a text code.')}</p>
          )}
          <FloatField label={tr("رمز تازه", 'New password')} value={nextPassword}
              onChange={(event) => setNextPassword(event.target.value)}
              type="password"
              autoComplete="new-password"
              dir="ltr"
              minLength={8}
              required />
          <Button tone="ghost" block type="submit">
            {hasPassword ? tr('عوض کردن رمز', 'Change password') : tr('گذاشتن رمز', 'Set a password')}
          </Button>
        </form>
      </section>

      {meQuery.data?.is_admin ? (
        <section className="setting-group">
          <h2>
            <IconLeaf size={13} /> {tr('مدیریت', 'Admin')}
          </h2>
          <Button tone="ghost" block onClick={() => void navigate('/admin')}>
            {tr('پنل مدیریت: قیمت‌ها، کاتالوگ و کاربرها', 'Admin panel: prices, catalog and users')}
          </Button>
        </section>
      ) : null}

      {onOpenHousehold ? (
        <section className="setting-group">
          <h2>
            <IconLeaf size={13} /> {tr('خانوار', 'Household')}
          </h2>
          <Button tone="ghost" block onClick={onOpenHousehold}>
            {tr('اعضا، دعوت و فعالیت خانوار', 'Members, invites and household activity')}
          </Button>
        </section>
      ) : null}

      <section className="setting-group">
        <h2>
          <IconPalette size={13} /> {tr('ظاهر', 'Appearance')}
        </h2>
        <div className="card setting-form">
          <p className="quiet">{tr('تم', 'Theme')}</p>
          <Choice<ThemeChoice>
            value={prefs.theme}
            label={tr("تم", 'Theme')}
            onChange={(theme) => patch({ theme })}
            options={[
              { id: 'light', label: tr('روشن', 'Light') },
              { id: 'dark', label: tr('تیره', 'Dark') },
              { id: 'system', label: tr('سیستم', 'System') },
            ]}
          />
          <p className="quiet">{tr('سبک ظاهر', 'App style')}</p>
          <Choice<AppStyle>
            value={prefs.style}
            label={tr('سبک ظاهر', 'App style')}
            onChange={(style) => patch({ style })}
            options={[
              { id: 'modern', label: tr('نوین', 'Modern') },
              { id: 'bloom', label: tr('بلوم (مثل صفحهٔ ورود)', 'Bloom (like sign-in)') },
            ]}
          />
          {prefs.style === 'modern' ? (
            <>
            <p className="quiet">{tr('رنگ اصلی', 'Accent color')}</p>
            <Swatches<AccentChoice>
              value={prefs.accent}
              label={tr("رنگ اصلی", 'Accent color')}
              onChange={(accent) => patch({ accent })}
              options={accents.map((accent) => ({ ...accent, demo: swatchDemo[accent.id] }))}
            />
            </>
          ) : null}
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconType size={13} /> {tr('خوانایی', 'Readability')}
        </h2>
        <div className="card setting-form">
          <p className="quiet">{tr('اندازهٔ نوشته', 'Text size')}</p>
          <Choice<TypeScale>
            value={prefs.scale}
            label={tr("اندازهٔ نوشته", 'Text size')}
            onChange={(scale) => patch({ scale })}
            options={[
              { id: 'normal', label: tr('معمولی', 'Normal') },
              { id: 'large', label: tr('درشت', 'Large') },
              { id: 'huge', label: tr('خیلی درشت', 'Extra large') },
            ]}
          />
          <p className="quiet">{tr('فاصله‌ها', 'Spacing')}</p>
          <Choice<Density>
            value={prefs.density}
            label={tr("فاصله‌ها", 'Spacing')}
            onChange={(density) => patch({ density })}
            options={[
              { id: 'comfortable', label: tr('باز', 'Comfortable') },
              { id: 'compact', label: tr('جمع', 'Compact') },
            ]}
          />
          <p className="quiet">{tr('رقم‌ها', 'Digits')}</p>
          <Choice<DigitStyle>
            value={prefs.digits}
            label={tr("رقم‌ها", 'Digits')}
            onChange={(digits) => patch({ digits })}
            options={[
              { id: 'fa', label: '۱ ۲ ۳' },
              { id: 'latn', label: '1 2 3' },
            ]}
          />
          <p className="quiet">{tr('حرکت', 'Motion')}</p>
          <Choice<MotionChoice>
            value={prefs.motion}
            label={tr("حرکت", 'Motion')}
            onChange={(motion) => patch({ motion })}
            options={[
              { id: 'full', label: tr('روان', 'Smooth') },
              { id: 'reduce', label: tr('ثابت', 'Reduced') },
            ]}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconGear size={13} /> {tr('آشپزخانه', 'Kitchen')}
        </h2>
        <div className="card setting-form" style={{ paddingBlock: 2 }}>
          <Toggle
            on={prefs.confirmCook}
            label={tr("تأیید دوبارهٔ پخت", 'Confirm before cooking')}
            hint={tr("دکمهٔ پخت یک بار دیگر می‌پرسد.", 'The cook button asks once more.')}
            onChange={(confirmCook) => patch({ confirmCook })}
          />
          <Toggle
            on={prefs.showLowStock}
            label={tr("قلم‌های زیر آستانه", 'Items below threshold')}
            hint={tr("در خانه و یخچال نشان داده می‌شوند.", 'Shown on Home and in the pantry.')}
            onChange={(showLowStock) => patch({ showLowStock })}
          />
          <Toggle
            on={prefs.showPrices}
            label={tr("قیمت سبد", 'Basket prices')}
            hint={tr("مبلغ فروشگاه‌ها در خرید دیده می‌شود.", 'Store prices appear in Shopping.')}
            onChange={(showPrices) => patch({ showPrices })}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconType size={13} /> {tr('زبان و منطقه', 'Language and region')}
        </h2>
        <div className="card setting-form">
          <p className="quiet">{tr('زبان', 'Language')}</p>
          <Choice<Language>
            value={prefs.language}
            label={tr("زبان", 'Language')}
            onChange={(language) => patch({ language })}
            options={[
              { id: 'fa', label: 'فارسی' },
              { id: 'en', label: 'English' },
            ]}
          />
          <p className="quiet">{tr('تقویم', 'Calendar')}</p>
          <Choice<CalendarChoice>
            value={prefs.calendar}
            label={tr("تقویم", 'Calendar')}
            onChange={(calendar) => patch({ calendar })}
            options={[
              { id: 'shamsi', label: tr('شمسی', 'Solar Hijri') },
              { id: 'gregorian', label: tr('میلادی', 'Gregorian') },
            ]}
          />
          <p className="quiet">{tr('واحد پول', 'Currency')}</p>
          <Choice<Currency>
            value={prefs.currency}
            label={tr("واحد پول", 'Currency')}
            onChange={(currency) => patch({ currency })}
            options={[
              { id: 'toman', label: tr('تومان', 'Toman') },
              { id: 'rial', label: tr('ریال', 'Rial') },
            ]}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconLeaf size={13} /> {tr('انبار', 'Storage')}
        </h2>
        <div className="card setting-form">
          <Select
            label={tr("محل پیش‌فرض قلم تازه", 'Default location for new items')}
            value={String(prefs.defaultLocation)}
            onChange={(event) => patch({ defaultLocation: Number(event.target.value) })}
            options={[
              { value: '0', label: tr('خودکار', 'Automatic') },
              ...locations.map((loc) => ({ value: String(loc.location_id), label: loc.name })),
            ]}
          />
          <p className="quiet">{tr('هشدار انقضا از چند روز قبل', 'Warn about expiry this many days ahead')}</p>
          <NumberStepper
            label={tr("روزهای هشدار انقضا", 'Expiry warning days')}
            value={prefs.expiryWarnDays}
            min={0}
            max={14}
            unit={tr("روز", 'days')}
            onChange={(expiryWarnDays) => patch({ expiryWarnDays })}
          />
          <p className="quiet">{tr('ترتیب مصرف', 'Use order')}</p>
          <Choice<ConsumeOrder>
            value={prefs.consumeOrder}
            label={tr("ترتیب مصرف", 'Use order')}
            onChange={(consumeOrder) => patch({ consumeOrder })}
            options={[
              { id: 'fefo', label: tr('اول آنچه زودتر منقضی می‌شود', 'Soonest to expire first') },
              { id: 'manual', label: tr('دستی', 'Manual') },
            ]}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconGear size={13} /> {tr('پخت', 'Cooking')}
        </h2>
        <div className="card setting-form">
          <p className="quiet">{tr('تعداد نفرات پیش‌فرض', 'Default number of servings')}</p>
          <NumberStepper
            label={tr("نفرات پیش‌فرض", 'Default servings')}
            value={prefs.defaultServings}
            min={1}
            max={20}
            unit={tr("نفر", 'servings')}
            onChange={(defaultServings) => patch({ defaultServings })}
          />
          <Toggle
            on={prefs.keepAwake}
            label={tr("صفحه روشن بماند", 'Keep screen on')}
            hint={tr("هنگام دنبال کردن دستور پخت صفحه خاموش نمی‌شود.", 'The screen stays on while you follow a recipe.')}
            onChange={(keepAwake) => patch({ keepAwake })}
          />
          <p className="quiet">{tr('رژیم و محدودیت‌ها', 'Diet and restrictions')}</p>
          <div className="choice" role="group" aria-label={tr("رژیم و محدودیت‌ها", 'Diet and restrictions')}>
            {dietOptions().map((diet) => (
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
          <IconGear size={13} /> {tr('اعلان‌ها', 'Notifications')}
        </h2>
        <div className="card setting-form" style={{ paddingBlock: 2 }}>
          <Toggle
            on={prefs.notifyExpiry}
            label={tr("انقضای نزدیک", 'Expiring soon')}
            hint={tr("وقتی قلمی به پایان تاریخش نزدیک می‌شود.", 'When an item nears its expiry date.')}
            onChange={(notifyExpiry) => patch({ notifyExpiry })}
          />
          <Toggle
            on={prefs.notifyShopping}
            label={tr("فهرست خرید", 'Shopping list')}
            hint={tr("وقتی قلمی زیر آستانه می‌رود یا فهرست عوض می‌شود.", 'When an item drops below its threshold or the list changes.')}
            onChange={(notifyShopping) => patch({ notifyShopping })}
          />
          <Toggle
            on={prefs.notifyHousehold}
            label={tr("فعالیت خانوار", 'Household activity')}
            hint={tr("تغییراتی که اعضای دیگر می‌دهند.", 'Changes made by other members.')}
            onChange={(notifyHousehold) => patch({ notifyHousehold })}
          />
          <Toggle
            on={prefs.notifyWeekly}
            label={tr("خلاصهٔ هفتگی", 'Weekly summary')}
            hint={tr("مصرف، دورریز و برنامهٔ هفتهٔ بعد.", 'Usage, waste and next week\'s plan.')}
            onChange={(notifyWeekly) => patch({ notifyWeekly })}
          />
          <div className="filter-row">
            <label className="field">
              <span>{tr('ساعت سکوت از', 'Quiet hours from')}</span>
              <input
                type="time"
                dir="ltr"
                value={prefs.quietFrom}
                onChange={(event) => patch({ quietFrom: event.target.value })}
              />
            </label>
            <label className="field">
              <span>{tr('تا', 'Until')}</span>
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
          <IconLeaf size={13} /> {tr('دستیار', 'Assistant')}
        </h2>
        <div className="card setting-form">
          <Toggle
            on={prefs.assistantOn}
            label={tr("دستیار آشپزی", 'Cooking assistant')}
            hint={tr("میانبر و گفتگوی دستیار در برنامه.", 'Assistant shortcut and chat in the app.')}
            onChange={(assistantOn) => patch({ assistantOn })}
          />
          <p className="quiet">{tr('جزئیات پاسخ', 'Answer detail')}</p>
          <Choice<Detail>
            value={prefs.assistantDetail}
            label={tr("جزئیات پاسخ", 'Answer detail')}
            onChange={(assistantDetail) => patch({ assistantDetail })}
            options={[
              { id: 'short', label: tr('کوتاه', 'Short') },
              { id: 'full', label: tr('کامل', 'Full') },
            ]}
          />
          <Toggle
            on={prefs.assistantConfirm}
            label={tr("تأیید هر تغییر", 'Confirm every change')}
            hint={tr("تغییری که دستیار پیشنهاد می‌دهد تا تأیید شما اعمال نمی‌شود.", 'Changes the assistant suggests are not applied until you confirm.')}
            onChange={(assistantConfirm) => patch({ assistantConfirm })}
          />
        </div>
      </section>

      <section className="setting-group">
        <h2>
          <IconRefresh size={13} /> {tr('برنامه', 'App')}
        </h2>
        <div className="version-row">
          <span>{tr('نسخهٔ نصب‌شده', 'Installed version')}</span>
          <b>{version}</b>
        </div>
        <Button tone="plain" block onClick={onOpenGallery}>
          <IconPalette size={16} />
          {tr('نمونهٔ اجزای طراحی', 'Design component gallery')}
        </Button>
        <button type="button" className="logout" onClick={onLogout}>
          <IconLogout size={17} />
          {tr('خروج از حساب', 'Sign out')}
        </button>
        <PrivacyLink />
        <DeleteAccount hasPassword={hasPassword} onDeleted={onLogout} />
      </section>
    </div>
  )
}

/** Closing the account for good: the password, or the word «حذف» for accounts made by SMS code. */
function PrivacyLink() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="privacy-link" onClick={() => setOpen(true)}>
        {tr('سیاست حریم خصوصی', 'Privacy policy')}
      </button>
      <PrivacySheet open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function DeleteAccount({ hasPassword, onDeleted }: { hasPassword: boolean; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const word = 'حذف'

  function close() {
    if (busy) return
    setOpen(false)
    setSecret('')
    setError('')
  }

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      await writeJson('/api/identity/me/delete', hasPassword ? { password: secret } : { confirm: secret })
      setOpen(false)
      onDeleted()
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : tr('حذف حساب انجام نشد.', 'Could not delete the account.'))
    }
    setBusy(false)
  }

  return (
    <>
      <button type="button" className="delete-account" onClick={() => setOpen(true)}>
        {tr('حذف حساب', 'Delete account')}
      </button>
      <Dialog
        open={open}
        onClose={close}
        title={tr('حذف همیشگی حساب', 'Delete your account')}
        actions={
          <>
            <Button tone="ghost" onClick={close} disabled={busy}>
              {tr('انصراف', 'Cancel')}
            </Button>
            <Button tone="ink" disabled={busy || !secret.trim()} onClick={() => void confirm()}>
              {busy ? tr('در حال حذف…', 'Deleting…') : tr('حذف همیشگی', 'Delete for good')}
            </Button>
          </>
        }
      >
        <p>
          {tr(
            'حساب و همهٔ داده‌هایت (موجودی، دستورها، خریدها، برنامهٔ هفته و خانوارهایی که ساخته‌ای) برای همیشه پاک می‌شود و برگشت ندارد.',
            'Your account and everything in it (stock, recipes, purchases, meal plans and the households you made) is deleted for good. This cannot be undone.',
          )}
        </p>
        <FloatField
          label={hasPassword ? tr('رمز حساب', 'Your password') : tr(`برای تأیید بنویس «${word}»`, `Type “${word}” to confirm`)}
          type={hasPassword ? 'password' : 'text'}
          autoComplete={hasPassword ? 'current-password' : 'off'}
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
        />
        {error ? <Status>{error}</Status> : null}
      </Dialog>
    </>
  )
}
