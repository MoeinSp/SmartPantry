import { useEffect, useState } from 'react'

import { IconBag, IconBook, IconCalendar, IconChat, IconDownload, IconFridge, IconScan, IconUser, type Icon } from '../lib/icons'
import { tr } from '../lib/i18n'
import { localDigits } from '../lib/format'
import { signInOptions } from './GateView'
import { loadPrefs, savePrefs } from '../prefs'

/**
 * The public page a visitor sees on the website before signing in: what
 * SmartPantry is, what it does, the Android download, and the way in. The
 * Android app skips it and opens on the sign-in screen.
 */

const FALLBACK_APK = '/smartpantry.apk'

type Feature = { icon: Icon; title: [string, string]; text: [string, string] }

const FEATURES: Feature[] = [
  {
    icon: IconFridge,
    title: ['موجودی یخچال و کابینت', 'Fridge and pantry stock'],
    text: [
      'هر چه در یخچال، فریزر و کابینت داری با مقدار و تاریخ انقضا یک‌جا می‌بینی و پیش از خراب شدن خبردار می‌شوی.',
      'See everything in your fridge, freezer and cupboards with amounts and expiry dates, and get warned before food goes off.',
    ],
  },
  {
    icon: IconBook,
    title: ['دستور پخت از همان چیزی که داری', 'Recipes from what you have'],
    text: [
      'دستورها بر اساس موجودی‌ات مرتب می‌شوند؛ هنگام پخت، مواد مصرف‌شده خودکار از موجودی کم می‌شود.',
      'Recipes are ranked by what you already have, and cooking one takes the ingredients out of your stock.',
    ],
  },
  {
    icon: IconBag,
    title: ['لیست خرید خودکار', 'Shopping list that fills itself'],
    text: [
      'اقلام رو به اتمام و مواد لازم دستورها خودشان به لیست خرید می‌آیند؛ خریدها و هزینهٔ ماهانه هم ثبت می‌شود.',
      'Low items and the ingredients your recipes need go straight to the list, and purchases add up into monthly spending.',
    ],
  },
  {
    icon: IconCalendar,
    title: ['برنامهٔ غذایی هفته', 'Weekly meal plan'],
    text: [
      'وعده‌های هفته را بچین و با یک دکمه لیست خرید همان هفته را بساز.',
      "Plan the week's meals and turn the plan into that week's shopping list in one tap.",
    ],
  },
  {
    icon: IconChat,
    title: ['دستیار آشپزخانه', 'Kitchen assistant'],
    text: [
      'بپرس «امشب چی بپزم؟» یا «لیست خرید مهمانی ۸ نفره»؛ دستیار پیشنهاد می‌دهد و فقط با تأیید تو تغییری می‌دهد.',
      'Ask "what should I cook tonight?" or "a shopping list for 8 guests"; it suggests, and changes nothing until you approve.',
    ],
  },
  {
    icon: IconUser,
    title: ['مشترک با خانواده', 'Shared with your household'],
    text: [
      'اعضای خانه یک موجودی و یک لیست خرید مشترک دارند و تغییرها برای همه همان لحظه دیده می‌شود.',
      'Everyone at home shares one stock and one shopping list, and changes show up for everyone at once.',
    ],
  },
  {
    icon: IconScan,
    title: ['بارکد و عکس رسید', 'Barcodes and receipt photos'],
    text: [
      'با اسکن بارکد یا عکس رسید خرید، اقلام را سریع‌تر وارد کن.',
      'Scan a barcode or snap a receipt to add items faster.',
    ],
  },
]

const STEPS: [string, string][] = [
  ['با شمارهٔ موبایل یا ایمیل حساب بساز.', 'Create an account with your mobile number or email.'],
  ['خوراکی‌های خانه را اضافه کن؛ با بارکد یا عکس رسید سریع‌تر است.', "Add the food you have; barcodes and receipts make it quicker."],
  ['ببین چه چیزی رو به اتمام است، چه بپزی و چه بخری.', "See what's running out, what to cook and what to buy."],
]

/** Light or dark, as the page is showing it now. */
function shownTheme(): 'light' | 'dark' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

function ThemeButton() {
  const [theme, setTheme] = useState(shownTheme)
  const dark = theme === 'dark'
  const flip = () => {
    const next = dark ? 'light' : 'dark'
    savePrefs({ ...loadPrefs(), theme: next })
    setTheme(next)
  }
  return (
    <button
      type="button"
      className="landing-theme"
      onClick={flip}
      aria-label={dark ? tr('حالت روشن', 'Light mode') : tr('حالت تیره', 'Dark mode')}
      title={dark ? tr('حالت روشن', 'Light mode') : tr('حالت تیره', 'Dark mode')}
    >
      {dark ? (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="4.5" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
        </svg>
      )}
    </button>
  )
}

export function LandingView({ onStart }: { onStart: () => void }) {
  const [apk, setApk] = useState(FALLBACK_APK)

  // The newest Android build, from the same manifest the app updates from.
  // Also ask now how sign-in works, so the form opens already settled.
  useEffect(() => {
    void signInOptions()
    let live = true
    fetch('/app-release.json', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((release: { apkUrl?: string } | null) => {
        if (live && release?.apkUrl) setApk(release.apkUrl)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const year = tr(
    localDigits(new Intl.DateTimeFormat('fa-IR-u-nu-latn', { year: 'numeric' }).format(new Date())),
    String(new Date().getFullYear()),
  )

  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="landing-brand" href="/" aria-label="SmartPantry">
          <span className="landing-logo" aria-hidden="true" />
          SmartPantry
        </a>
        <nav className="landing-nav-actions" aria-label={tr('دسترسی سریع', 'Quick links')}>
          <ThemeButton />
          <a className="landing-link" href={apk} download>
            {tr('دانلود اندروید', 'Android app')}
          </a>
          <button type="button" className="landing-btn landing-btn-small" onClick={onStart}>
            {tr('ورود / ثبت‌نام', 'Sign in')}
          </button>
        </nav>
      </header>

      <div className="landing-main">
        <section className="landing-hero">
          <div className="landing-hero-text">
            <p className="landing-kicker">{tr('مدیریت هوشمند آشپزخانه', 'A smarter kitchen')}</p>
            <h1>{tr('بدان چه داری، چه بپزی و چه بخری', 'Know what you have, what to cook and what to buy')}</h1>
            <p className="landing-lead">
              {tr(
                'SmartPantry موجودی یخچال و کابینت را با تاریخ انقضا نگه می‌دارد، از همان چیزی که داری دستور پخت پیشنهاد می‌دهد، لیست خرید را خودش می‌سازد و هزینه‌های خرید را حساب می‌کند؛ تا غذای کمتری دور ریخته شود.',
                'SmartPantry keeps your fridge and pantry with expiry dates, suggests recipes from what you already have, builds the shopping list for you and tracks what you spend, so less food goes to waste.',
              )}
            </p>
            <div className="landing-cta">
              <button type="button" className="landing-btn" onClick={onStart}>
                {tr('شروع کن', 'Get started')}
              </button>
              <a className="landing-btn landing-btn-ghost" href={apk} download>
                <IconDownload size={18} />
                {tr('دانلود برای اندروید', 'Download for Android')}
              </a>
            </div>
            <p className="landing-note">{tr('روی وب و اندروید، با یک حساب.', 'On the web and Android, with one account.')}</p>
          </div>

          <div className="landing-preview" aria-hidden="true">
            <div className="landing-card">
              <p className="landing-card-title">{tr('یخچال', 'Fridge')}</p>
              <ul>
                <li>
                  <span>{tr('شیر', 'Milk')}</span>
                  <em data-tone="warn">{tr('فردا', 'Tomorrow')}</em>
                </li>
                <li>
                  <span>{tr('تخم‌مرغ', 'Eggs')}</span>
                  <em>{tr('۸ عدد', '8')}</em>
                </li>
                <li>
                  <span>{tr('گوجه‌فرنگی', 'Tomatoes')}</span>
                  <em>{tr('۱ کیلو', '1 kg')}</em>
                </li>
                <li>
                  <span>{tr('پنیر', 'Cheese')}</span>
                  <em data-tone="warn">{tr('۳ روز', '3 days')}</em>
                </li>
              </ul>
            </div>
            <div className="landing-card landing-card-accent">
              <p className="landing-card-title">{tr('امروز چه بپزیم؟', 'Cook today')}</p>
              <strong>{tr('املت گوجه‌فرنگی', 'Tomato omelette')}</strong>
              <span>{tr('همهٔ مواد را داری', 'You have everything')}</span>
            </div>
          </div>
        </section>

        <section className="landing-section" aria-labelledby="landing-features">
          <h2 id="landing-features">{tr('چه کارهایی می‌کند', 'What it does')}</h2>
          <ul className="landing-features">
            {FEATURES.map((feature) => {
              const Glyph = feature.icon
              return (
                <li key={feature.title[1]} className="landing-feature">
                  <span className="landing-feature-icon">
                    <Glyph size={22} />
                  </span>
                  <h3>{tr(...feature.title)}</h3>
                  <p>{tr(...feature.text)}</p>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="landing-section" aria-labelledby="landing-steps">
          <h2 id="landing-steps">{tr('چطور کار می‌کند', 'How it works')}</h2>
          <ol className="landing-steps">
            {STEPS.map((step, index) => (
              <li key={step[1]}>
                <span className="landing-step-no">{localDigits(String(index + 1))}</span>
                <p>{tr(...step)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="landing-final">
          <h2>{tr('آشپزخانه‌ات را از امروز مرتب کن', 'Get your kitchen in order today')}</h2>
          <div className="landing-cta">
            <button type="button" className="landing-btn" onClick={onStart}>
              {tr('ورود / ثبت‌نام', 'Sign in or sign up')}
            </button>
            <a className="landing-btn landing-btn-ghost" href={apk} download>
              <IconDownload size={18} />
              {tr('دانلود اندروید', 'Android app')}
            </a>
          </div>
        </section>
      </div>

      <footer className="landing-footer">
        <span>
          © {year} SmartPantry · smartpantry.ir · <a href="/privacy.html">{tr('حریم خصوصی', 'Privacy')}</a>
        </span>
        <span>{tr('مدیریت موجودی آشپزخانه، دستور پخت و خرید خانه', 'Kitchen stock, recipes and household shopping')}</span>
      </footer>
    </div>
  )
}
