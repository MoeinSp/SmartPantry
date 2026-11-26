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
  type Density,
  type DigitStyle,
  type MotionChoice,
  type Prefs,
  type ThemeChoice,
  type TypeScale,
} from '../prefs'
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
          <IconRefresh size={13} /> برنامه
        </h2>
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