import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, errorText } from '../lib/api'
import { IconArrowLeft, IconEye, IconEyeOff, IconLock, IconMail, IconUser } from '../lib/icons'
import { Status } from '../components/ui'
import { tr } from '../lib/i18n'

type Mode = 'login' | 'register'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** A rough strength score for the password hint: 0 (too short) to 3 (strong). */
export function passwordStrength(value: string): 0 | 1 | 2 | 3 {
  if (value.length < 8) return 0
  let score = 1
  if (/[A-Za-z]/.test(value) && /\d/.test(value)) score++
  if (value.length >= 12 || /[^A-Za-z0-9]/.test(value)) score++
  return Math.min(score, 3) as 1 | 2 | 3
}

function strengthText(level: 0 | 1 | 2 | 3): string {
  return [tr('دست‌کم ۸ نویسه', 'At least 8 characters'), tr('قابل قبول', 'Fair'), tr('خوب', 'Good'), tr('قوی', 'Strong')][level]
}

/** One pill-shaped input with its icon on the start side and a hint below. */
function GateField({
  icon,
  hint,
  invalid,
  children,
  extra,
}: {
  icon: ReactNode
  hint: string
  invalid: boolean
  children: ReactNode
  extra?: ReactNode
}) {
  return (
    <div className="gate-field" data-invalid={invalid ? '' : undefined}>
      <div className="gate-pill">
        <span className="gate-pill-icon" aria-hidden="true">
          {icon}
        </span>
        {children}
        {extra}
      </div>
      <small>{hint}</small>
    </div>
  )
}

/** ورود/ثبت‌نام: کارت سفید با موج‌های رنگی بالا و پایین، فیلدهای کپسولی و دکمهٔ فلش. */
export function GateView({ onEnter }: { onEnter: (token: string, name: string, isNew: boolean, refresh: string | null) => void }) {
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState({ email: false, secret: false, name: false })
  const sheet = useRef<HTMLFormElement>(null)

  // Keep the focused field visible while the on-screen keyboard opens or closes.
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const keepFocusedVisible = () => {
      const active = document.activeElement
      if (active instanceof HTMLElement && sheet.current?.contains(active)) {
        active.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
    }
    viewport.addEventListener('resize', keepFocusedVisible)
    return () => viewport.removeEventListener('resize', keepFocusedVisible)
  }, [])

  const emailOk = EMAIL.test(email.trim())
  const strength = passwordStrength(password)
  const nameOk = name.trim().length >= 2
  const ready = emailOk && password.length >= 8 && (mode === 'login' || nameOk)
  const login = mode === 'login'

  function switchMode(next: Mode) {
    setMode(next)
    setError('')
    setTouched({ email: false, secret: false, name: false })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setTouched({ email: true, secret: true, name: true })
    if (!ready) {
      setError(tr('چند مورد هنوز کامل نیست؛ راهنمای زیر هر خانه را ببین.', 'A few things are still missing. Check the hint under each field.'))
      return
    }
    setError('')
    setBusy(true)
    try {
      const response = await fetch(api(login ? '/api/identity/login' : '/api/identity/register'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          login ? { email: email.trim(), password } : { email: email.trim(), password, display_name: name.trim() },
        ),
      })
      const payload = (await response.json().catch(() => ({}))) as {
        detail?: unknown
        access_token?: string
        refresh_token?: string
        display_name?: string
      }
      if (!response.ok || !payload.access_token || !payload.display_name) {
        const fallback =
          response.status === 401
            ? tr('ایمیل یا رمز درست نیست.', 'Email or password is incorrect.')
            : response.status === 409
              ? tr('با این ایمیل قبلاً حساب ساخته شده؛ از «ورود» استفاده کن.', 'An account with this email already exists. Sign in instead.')
              : login
                ? tr('ورود انجام نشد. اتصال اینترنت را بررسی کن و دوباره بزن.', 'Sign-in failed. Check your connection and try again.')
                : tr('ساختن حساب انجام نشد. اتصال اینترنت را بررسی کن و دوباره بزن.', 'Could not create the account. Check your connection and try again.')
        throw new Error(errorText(payload, fallback))
      }
      onEnter(payload.access_token, payload.display_name, !login, payload.refresh_token ?? null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : tr('ورود انجام نشد', 'Sign-in failed'))
      setBusy(false)
    }
  }

  const emailBad = touched.email && email.length > 0 && !emailOk
  const passwordBad = touched.secret && password.length > 0 && password.length < 8
  const passwordHint = login
    ? tr('رمزی که موقع ساختن حساب گذاشتی', 'The password you chose when you signed up')
    : password
      ? `${tr('قدرت رمز', 'Strength')}: ${strengthText(strength)}`
      : tr('دست‌کم ۸ نویسه؛ ترکیب حرف و عدد امن‌تر است', 'At least 8 characters; mixing letters and numbers is safer')

  return (
    <div className="screen gate-screen">
      <svg className="gate-wave gate-wave-top" viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="gate-grad-top" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--gate-a)" />
            <stop offset="0.55" stopColor="var(--gate-b)" />
            <stop offset="1" stopColor="var(--gate-c)" />
          </linearGradient>
        </defs>
        <path
          d="M0 0H400V96C372 70 338 58 300 72C258 88 236 128 184 126C130 124 112 74 66 70C38 68 18 82 0 98Z"
          fill="url(#gate-grad-top)"
        />
      </svg>
      <svg className="gate-wave gate-wave-bottom" viewBox="0 0 160 260" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="gate-grad-bottom" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--gate-b)" />
            <stop offset="1" stopColor="var(--gate-c)" />
          </linearGradient>
        </defs>
        <path
          d="M0 0C20 22 44 40 40 84C36 126 8 142 22 186C34 222 80 230 110 260H0Z"
          fill="url(#gate-grad-bottom)"
        />
      </svg>

      <form className="gate-sheet" ref={sheet} onSubmit={submit} noValidate data-mode={mode}>
        <header className="gate-head" key={mode}>
          <p className="gate-brand">SmartPantry</p>
          <h1>{login ? tr('سلام', 'Hello') : tr('ساختن حساب', 'Create account')}</h1>
          <p className="lead">{login ? tr('وارد حساب آشپزخانه‌ات شو', 'Sign in to your kitchen') : tr('در کمتر از یک دقیقه شروع کن', 'Get started in under a minute')}</p>
        </header>

        <div className="gate-fields">
          {!login ? (
            <GateField
              icon={<IconUser size={17} />}
              invalid={touched.name && !nameOk}
              hint={touched.name && !nameOk ? tr('دست‌کم دو حرف بنویس', 'Use at least two letters') : tr('اعضای خانوار تو را با این نام می‌بینند', 'Your household sees you by this name')}
            >
              <input
                aria-label={tr('نام', 'Name')}
                placeholder={tr('نام', 'Name')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, name: true }))}
                autoComplete="name"
                enterKeyHint="next"
                required
                minLength={2}
              />
            </GateField>
          ) : null}

          <GateField
            icon={<IconMail size={17} />}
            invalid={emailBad}
            hint={emailBad ? tr('شکل ایمیل درست نیست؛ مثل name@example.com', 'Enter a valid email, e.g. name@example.com') : tr('همان ایمیلی که با آن وارد می‌شوی', 'The email you sign in with')}
          >
            <input
              aria-label={tr('ایمیل', 'Email')}
              placeholder={tr('ایمیل', 'Email')}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, email: true }))}
              type="email"
              autoComplete="email"
              inputMode="email"
              enterKeyHint="next"
              dir="ltr"
              required
            />
          </GateField>

          <GateField
            icon={<IconLock size={17} />}
            invalid={passwordBad}
            hint={passwordHint}
            extra={
              <button
                type="button"
                className="gate-peek"
                aria-label={shown ? tr('پنهان کردن رمز', 'Hide password') : tr('نمایش رمز', 'Show password')}
                onClick={() => setShown((current) => !current)}
              >
                {shown ? <IconEyeOff size={17} /> : <IconEye size={17} />}
              </button>
            }
          >
            <input
              aria-label={tr('رمز', 'Password')}
              placeholder={tr('رمز', 'Password')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, secret: true }))}
              type={shown ? 'text' : 'password'}
              autoComplete={login ? 'current-password' : 'new-password'}
              enterKeyHint="go"
              dir="ltr"
              required
              minLength={8}
            />
          </GateField>
          {!login ? (
            <span className="gate-strength" data-level={strength} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          ) : null}
        </div>

        {error ? <Status>{error}</Status> : null}

        <div className="gate-actions">
          <button className="gate-submit" type="submit" disabled={busy}>
            <span>{busy ? tr('در حال بررسی…', 'Checking…') : login ? tr('ورود', 'Sign in') : tr('ساختن حساب', 'Create account')}</span>
            <i className="gate-go" aria-hidden="true" data-busy={busy ? '' : undefined}>
              <IconArrowLeft size={18} />
            </i>
          </button>
        </div>

        <p className="gate-switch">
          {login ? tr('حساب نداری؟ ', 'No account? ') : tr('قبلاً حساب ساخته‌ای؟ ', 'Already have an account? ')}
          <button type="button" onClick={() => switchMode(login ? 'register' : 'login')}>
            {login ? tr('ثبت‌نام کن', 'Sign up') : tr('وارد شو', 'Sign in')}
          </button>
        </p>
      </form>
    </div>
  )
}
