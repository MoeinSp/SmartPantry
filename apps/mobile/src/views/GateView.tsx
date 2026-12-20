import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, errorText } from '../lib/api'
import { IconArrowLeft, IconEye, IconEyeOff, IconKey, IconLock, IconMail, IconPhone, IconUser } from '../lib/icons'
import { Button, Status } from '../components/ui'
import { BottomSheet } from '../components/overlays'
import { PrivacySheet } from '../components/PrivacySheet'
import { tr } from '../lib/i18n'
import { localDigits } from '../lib/format'

type Mode = 'login' | 'register'

const NEED_CONSENT = () => tr('برای ساختن حساب، سیاست حریم خصوصی را بخوان و تیکش را بزن.', 'To create an account, read the privacy policy and tick the box.')
/** How to sign in: a texted code to a mobile number, or email/number + password. */
type Method = 'phone' | 'password'
/** The steps of signing in by code. */
type Step = 'number' | 'code' | 'name'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const LATIN_DIGITS = (value: string) =>
  value.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))

/** 09xxxxxxxxx from the ways people type an Iranian mobile number, or null. */
export function normalizePhone(value: string): string | null {
  let digits = LATIN_DIGITS(value).replace(/[\s\-()]/g, '')
  if (digits.startsWith('+98')) digits = '0' + digits.slice(3)
  else if (digits.startsWith('0098')) digits = '0' + digits.slice(4)
  else if (digits.startsWith('98') && digits.length === 12) digits = '0' + digits.slice(2)
  else if (digits.startsWith('9') && digits.length === 10) digits = '0' + digits
  return /^09\d{9}$/.test(digits) ? digits : null
}

type SessionPayload = {
  detail?: unknown
  access_token?: string
  refresh_token?: string
  display_name?: string
}

async function post(path: string, body: unknown): Promise<{ response: Response; payload: SessionPayload & Record<string, unknown> }> {
  const response = await fetch(api(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = (await response.json().catch(() => ({}))) as SessionPayload & Record<string, unknown>
  return { response, payload }
}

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

const SMS_KEY = 'smartpantry.sms'

function readSms(): boolean | null {
  try {
    const saved = localStorage.getItem(SMS_KEY)
    return saved === 'true' ? true : saved === 'false' ? false : null
  } catch {
    return null
  }
}

/** What this browser last heard about sign-in by SMS (null: never asked). */
let smsKnown: boolean | null = readSms()
let optionsAsk: Promise<boolean> | null = null

/**
 * Asks the server once whether it texts sign-in codes, and remembers the answer
 * so the next visit draws the right form straight away. The public page calls
 * it early so the answer is in before the visitor opens the form.
 */
export function signInOptions(): Promise<boolean> {
  optionsAsk ??= fetch(api('/api/identity/options'))
    .then((response) => (response.ok ? response.json() : { sms: false }))
    .then((options: { sms?: boolean }) => Boolean(options.sms))
    .catch(() => false)
    .then((sms) => {
      smsKnown = sms
      try {
        localStorage.setItem(SMS_KEY, String(sms))
      } catch {
        /* private mode: nothing to remember */
      }
      return sms
    })
  return optionsAsk
}

/** ورود/ثبت‌نام: کارت سفید با موج‌های رنگی بالا و پایین، فیلدهای کپسولی و دکمهٔ فلش. */
export function GateView({
  onEnter,
  onBack,
}: {
  onEnter: (token: string, name: string, isNew: boolean, refresh: string | null) => void
  /** On the website: back to the public page. */
  onBack?: () => void
}) {
  const [mode, setMode] = useState<Mode>('login')
  const [method, setMethod] = useState<Method>(() => (smsKnown ? 'phone' : 'password'))
  const [smsReady, setSmsReady] = useState<boolean | null>(smsKnown)
  const [step, setStep] = useState<Step>('number')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [wait, setWait] = useState(0)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState({ email: false, secret: false, name: false })
  const [forgot, setForgot] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [privacy, setPrivacy] = useState(false)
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

  // Does this server text codes? Start on the last answer this browser saw
  // (email and password the first time) and switch only if the server differs.
  useEffect(() => {
    let live = true
    const startedOn = smsKnown
    void signInOptions().then((sms) => {
      if (!live) return
      setSmsReady(sms)
      // The method tabs only show once SMS is known to work, so a visitor who
      // started on email and password never chose it: move them to the phone.
      setMethod((current) => (!sms ? 'password' : startedOn ? current : 'phone'))
    })
    return () => {
      live = false
    }
  }, [])

  // Count down to the next allowed resend.
  useEffect(() => {
    if (wait <= 0) return
    const timer = window.setTimeout(() => setWait((left) => left - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [wait])

  const usingPhone = method === 'phone'
  const phoneNumber = normalizePhone(phone)
  const codeOk = /^\d{5}$/.test(LATIN_DIGITS(code.trim()))
  // Signing in with a password takes an email or a mobile number.
  const identifier = email.trim()
  const identifierOk = EMAIL.test(identifier) || (mode === 'login' && normalizePhone(identifier) !== null)
  const emailOk = mode === 'login' ? identifierOk : EMAIL.test(identifier)
  const strength = passwordStrength(password)
  const nameOk = name.trim().length >= 2
  const ready = emailOk && password.length >= 8 && (mode === 'login' || nameOk)
  const login = mode === 'login'

  function switchMode(next: Mode) {
    setMode(next)
    setError('')
    setTouched({ email: false, secret: false, name: false })
  }

  function switchMethod(next: Method) {
    setMethod(next)
    setMode('login')
    setStep('number')
    setCode('')
    setError('')
    setTouched({ email: false, secret: false, name: false })
  }

  async function sendCode() {
    if (!phoneNumber) {
      setTouched((t) => ({ ...t, email: true }))
      setError(tr('شمارهٔ موبایل را کامل بنویس؛ مثل ۰۹۱۲۱۲۳۴۵۶۷', 'Enter a full mobile number, e.g. 09121234567'))
      return
    }
    const { response, payload } = await post('/api/identity/phone/code', { phone: phoneNumber })
    if (response.status === 429) {
      const after = Number(response.headers.get('Retry-After') ?? 0)
      // A code already went out a moment ago: go on and type it.
      if (step === 'number' && after > 0 && after <= 60) {
        setStep('code')
        setWait(after)
        return
      }
      throw new Error(errorText(payload, tr('درخواست کد زیاد بود؛ کمی بعد دوباره امتحان کن.', 'Too many code requests. Try again in a little while.')))
    }
    if (!response.ok) {
      throw new Error(errorText(payload, tr('ارسال پیامک انجام نشد. اتصال اینترنت را بررسی کن و دوباره بزن.', 'Could not send the text. Check your connection and try again.')))
    }
    setStep('code')
    setCode('')
    setWait(Number(payload.resend_after ?? 60))
  }

  async function verifyCode() {
    if (!codeOk) {
      setError(tr('کد ۵ رقمی پیامک را بنویس.', 'Type the 5-digit code from the text.'))
      return
    }
    if (step === 'name' && !nameOk) {
      setTouched((t) => ({ ...t, name: true }))
      setError(tr('نامت را بنویس تا حساب ساخته شود.', 'Add your name to create the account.'))
      return
    }
    if (step === 'name' && !agreed) {
      setError(NEED_CONSENT())
      return
    }
    const body: Record<string, string> = { phone: phoneNumber ?? phone, code: LATIN_DIGITS(code.trim()) }
    if (step === 'name') body.display_name = name.trim()
    const { response, payload } = await post('/api/identity/phone/verify', body)
    if (response.status === 409 && payload.detail === 'name_required') {
      // A new number: one more field, then the same code creates the account.
      setStep('name')
      return
    }
    if (!response.ok || !payload.access_token || !payload.display_name) {
      throw new Error(errorText(payload, tr('ورود انجام نشد. اتصال اینترنت را بررسی کن و دوباره بزن.', 'Sign-in failed. Check your connection and try again.')))
    }
    onEnter(payload.access_token, payload.display_name, step === 'name', payload.refresh_token ?? null)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (usingPhone) {
      setError('')
      setBusy(true)
      try {
        if (step === 'number') await sendCode()
        else await verifyCode()
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : tr('ورود انجام نشد', 'Sign-in failed'))
      }
      setBusy(false)
      return
    }
    setTouched({ email: true, secret: true, name: true })
    if (!ready) {
      setError(tr('چند مورد هنوز کامل نیست؛ راهنمای زیر هر خانه را ببین.', 'A few things are still missing. Check the hint under each field.'))
      return
    }
    if (!login && !agreed) {
      setError(NEED_CONSENT())
      return
    }
    setError('')
    setBusy(true)
    try {
      const { response, payload } = await post(
        login ? '/api/identity/login' : '/api/identity/register',
        login ? { email: identifier, password } : { email: identifier, password, display_name: name.trim() },
      )
      if (!response.ok || !payload.access_token || !payload.display_name) {
        const fallback =
          response.status === 401
            ? tr('ایمیل/شماره یا رمز درست نیست.', 'Email/number or password is incorrect.')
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
  const phoneBad = touched.email && phone.length > 0 && !phoneNumber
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

      {/* Desktop only: a glimpse of the app on the brand panel beside the form. */}
      <div className="gate-showcase" aria-hidden="true">
        <div className="gate-card gate-card-fridge">
          <p className="gate-card-label">{tr('یخچال', 'Fridge')}</p>
          <p className="gate-card-row">
            <span>{tr('شیر', 'Milk')}</span>
            <em data-tone="warn">{tr('فردا', 'Tomorrow')}</em>
          </p>
          <p className="gate-card-row">
            <span>{tr('تخم‌مرغ', 'Eggs')}</span>
            <em>{tr('۸ عدد', '8')}</em>
          </p>
          <p className="gate-card-row">
            <span>{tr('پنیر', 'Cheese')}</span>
            <em data-tone="warn">{tr('۳ روز', '3 days')}</em>
          </p>
        </div>
        <div className="gate-card gate-card-cook">
          <p className="gate-card-label">{tr('امشب چی بپزیم؟', 'Cook tonight')}</p>
          <strong>{tr('املت گوجه‌فرنگی', 'Tomato omelette')}</strong>
          <em data-tone="ok">{tr('همهٔ مواد را داری', 'You have everything')}</em>
        </div>
        <div className="gate-card gate-card-shop">
          <p className="gate-card-label">{tr('لیست خرید', 'Shopping list')}</p>
          <p className="gate-card-row">
            <span className="gate-check" data-done="true">{tr('نان', 'Bread')}</span>
            <span className="gate-check">{tr('ماست', 'Yogurt')}</span>
          </p>
        </div>
      </div>

      <form className="gate-sheet" ref={sheet} onSubmit={submit} noValidate data-mode={mode} data-method={method}>
        <header className="gate-head" key={mode}>
          <p className="gate-brand">SmartPantry</p>
          <h1>{login ? tr('سلام', 'Hello') : tr('ساختن حساب', 'Create account')}</h1>
          <p className="lead">
            {usingPhone
              ? step === 'number'
                ? tr('با شمارهٔ موبایل وارد شو؛ اگر حساب نداری همین‌جا ساخته می‌شود', 'Sign in with your mobile number; new numbers get an account')
                : step === 'code'
                  ? tr(`کد پیامک‌شده به ${localDigits(phoneNumber ?? phone)} را بنویس`, `Type the code texted to ${phoneNumber ?? phone}`)
                  : tr('خوش آمدی! نامت را بنویس تا حساب ساخته شود', 'Welcome! Add your name to create the account')
              : login
                ? tr('وارد حساب آشپزخانه‌ات شو', 'Sign in to your kitchen')
                : tr('در کمتر از یک دقیقه شروع کن', 'Get started in under a minute')}
          </p>
        </header>

        {smsReady && login ? (
          <div className="segment trio gate-method" role="tablist" aria-label={tr('روش ورود', 'How to sign in')}>
            <button type="button" role="tab" aria-selected={usingPhone} className={usingPhone ? 'chosen' : undefined} onClick={() => switchMethod('phone')}>
              {tr('شمارهٔ موبایل', 'Mobile number')}
            </button>
            <button type="button" role="tab" aria-selected={!usingPhone} className={!usingPhone ? 'chosen' : undefined} onClick={() => switchMethod('password')}>
              {tr('ایمیل و رمز', 'Email & password')}
            </button>
          </div>
        ) : null}

        {usingPhone ? (
          <div className="gate-fields">
            <GateField
              icon={<IconPhone size={17} />}
              invalid={phoneBad}
              hint={phoneBad ? tr('شمارهٔ موبایل ۱۱ رقمی؛ مثل ۰۹۱۲۱۲۳۴۵۶۷', 'An 11-digit mobile number, e.g. 09121234567') : tr('کد ورود به این شماره پیامک می‌شود', 'We text a sign-in code to this number')}
            >
              <input
                aria-label={tr('شمارهٔ موبایل', 'Mobile number')}
                placeholder={tr('شمارهٔ موبایل', 'Mobile number')}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                enterKeyHint={step === 'number' ? 'send' : 'next'}
                dir="ltr"
                readOnly={step !== 'number'}
                required
              />
            </GateField>

            {step !== 'number' ? (
              <GateField
                icon={<IconKey size={17} />}
                invalid={false}
                hint={
                  wait > 0
                    ? tr(`کد تا ۲ دقیقه معتبر است · ارسال دوباره تا ${localDigits(String(wait))} ثانیهٔ دیگر`, `Valid for 2 minutes · resend in ${wait}s`)
                    : tr('کد نرسید؟ دوباره بفرست', "Didn't get it? Send again")
                }
              >
                <input
                  aria-label={tr('کد پیامک', 'Text code')}
                  placeholder={tr('کد ۵ رقمی', '5-digit code')}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  enterKeyHint="go"
                  dir="ltr"
                  maxLength={5}
                  autoFocus
                  required
                />
              </GateField>
            ) : null}

            {step === 'name' ? (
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
                  enterKeyHint="go"
                  autoFocus
                  required
                  minLength={2}
                />
              </GateField>
            ) : null}

            {step !== 'number' ? (
              <p className="gate-links">
                <button type="button" onClick={() => { setStep('number'); setCode(''); setError('') }}>
                  {tr('تغییر شماره', 'Change number')}
                </button>
                <button
                  type="button"
                  disabled={wait > 0 || busy}
                  onClick={async () => {
                    setError('')
                    setBusy(true)
                    try {
                      await sendCode()
                    } catch (caught) {
                      setError(caught instanceof Error ? caught.message : tr('ارسال انجام نشد', 'Could not send'))
                    }
                    setBusy(false)
                  }}
                >
                  {tr('ارسال دوبارهٔ کد', 'Send the code again')}
                </button>
              </p>
            ) : null}
          </div>
        ) : (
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
            hint={
              emailBad
                ? login
                  ? tr('ایمیل یا شمارهٔ موبایل درست نیست', 'Enter a valid email or mobile number')
                  : tr('شکل ایمیل درست نیست؛ مثل name@example.com', 'Enter a valid email, e.g. name@example.com')
                : login
                  ? tr('ایمیل یا شمارهٔ موبایلی که با آن وارد می‌شوی', 'The email or mobile number you sign in with')
                  : tr('همان ایمیلی که با آن وارد می‌شوی', 'The email you sign in with')
            }
          >
            <input
              aria-label={login ? tr('ایمیل یا شماره', 'Email or number') : tr('ایمیل', 'Email')}
              placeholder={login ? tr('ایمیل یا شمارهٔ موبایل', 'Email or mobile number') : tr('ایمیل', 'Email')}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, email: true }))}
              type={login ? 'text' : 'email'}
              autoComplete={login ? 'username' : 'email'}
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
        )}

        {(usingPhone ? step === 'name' : !login) ? (
          <label className="gate-consent">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>
              {tr('', 'I have read and accept the ')}
              <button type="button" onClick={() => setPrivacy(true)}>
                {tr('سیاست حریم خصوصی', 'privacy policy')}
              </button>
              {tr(' را خواندم و می‌پذیرم', '')}
            </span>
          </label>
        ) : null}

        {error ? <Status>{error}</Status> : null}

        <div className="gate-actions">
          <button className="gate-submit" type="submit" disabled={busy}>
            <span>
              {busy
                ? tr('در حال بررسی…', 'Checking…')
                : usingPhone
                  ? step === 'number'
                    ? tr('دریافت کد', 'Get code')
                    : step === 'name'
                      ? tr('ساختن حساب', 'Create account')
                      : tr('ورود', 'Sign in')
                  : login
                    ? tr('ورود', 'Sign in')
                    : tr('ساختن حساب', 'Create account')}
            </span>
            <i className="gate-go" aria-hidden="true" data-busy={busy ? '' : undefined}>
              <IconArrowLeft size={18} />
            </i>
          </button>
        </div>

        {!usingPhone && login ? (
          <p className="gate-switch gate-forgot">
            <button type="button" onClick={() => setForgot(true)}>
              {tr('رمزت را فراموش کردی؟', 'Forgot your password?')}
            </button>
          </p>
        ) : null}

        {usingPhone ? null : (
        <p className="gate-switch">
          {login ? tr('حساب نداری؟ ', 'No account? ') : tr('قبلاً حساب ساخته‌ای؟ ', 'Already have an account? ')}
          <button type="button" onClick={() => switchMode(login ? 'register' : 'login')}>
            {login ? tr('ثبت‌نام با ایمیل', 'Sign up with email') : tr('وارد شو', 'Sign in')}
          </button>
        </p>
        )}

        {onBack ? (
          <p className="gate-switch gate-about">
            <button type="button" onClick={onBack}>
              {tr('SmartPantry چیست؟', 'What is SmartPantry?')}
            </button>
          </p>
        ) : null}
        <p className="gate-legal">
          <button type="button" onClick={() => setPrivacy(true)}>
            {tr('حریم خصوصی', 'Privacy')}
          </button>
        </p>
      </form>
      <PrivacySheet open={privacy} onClose={() => setPrivacy(false)} />
      <ForgotPassword
        open={forgot}
        smsReady={smsReady}
        initialPhone={normalizePhone(identifier) ?? ''}
        onClose={() => setForgot(false)}
        onEnter={(token, name, refresh) => {
          setForgot(false)
          onEnter(token, name, false, refresh)
        }}
      />
    </div>
  )
}

/** A new password through a texted code: number, then code and the new password. */
function ForgotPassword({
  open,
  smsReady,
  initialPhone,
  onClose,
  onEnter,
}: {
  open: boolean
  smsReady: boolean | null
  initialPhone: string
  onClose: () => void
  onEnter: (token: string, name: string, refresh: string | null) => void
}) {
  const [phone, setPhone] = useState(initialPhone)
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [secret, setSecret] = useState('')
  const [wait, setWait] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setPhone(initialPhone)
      setSent(false)
      setCode('')
      setSecret('')
      setError('')
    }
  }

  useEffect(() => {
    if (wait <= 0) return
    const timer = window.setTimeout(() => setWait((left) => left - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [wait])

  const number = normalizePhone(phone)

  async function sendCode() {
    if (!number) {
      setError(tr('شمارهٔ موبایل حسابت را کامل بنویس؛ مثل ۰۹۱۲۱۲۳۴۵۶۷', 'Enter your account’s full mobile number, e.g. 09121234567'))
      return
    }
    const { response, payload } = await post('/api/identity/phone/code', { phone: number })
    if (response.status === 429) {
      const after = Number(response.headers.get('Retry-After') ?? 0)
      if (!sent && after > 0 && after <= 60) {
        setSent(true)
        setWait(after)
        return
      }
      throw new Error(errorText(payload, tr('درخواست کد زیاد بود؛ کمی بعد دوباره امتحان کن.', 'Too many code requests. Try again in a little while.')))
    }
    if (!response.ok) throw new Error(errorText(payload, tr('ارسال پیامک انجام نشد.', 'Could not send the text.')))
    setSent(true)
    setWait(Number(payload.resend_after ?? 60))
  }

  async function reset() {
    const clean = LATIN_DIGITS(code.trim())
    if (!/^\d{5}$/.test(clean)) {
      setError(tr('کد ۵ رقمی پیامک را بنویس.', 'Type the 5-digit code from the text.'))
      return
    }
    if (secret.length < 8) {
      setError(tr('رمز تازه دست‌کم ۸ نویسه باشد.', 'The new password needs at least 8 characters.'))
      return
    }
    const { response, payload } = await post('/api/identity/password/reset', { phone: number, code: clean, new_password: secret })
    if (!response.ok || !payload.access_token || !payload.display_name) {
      throw new Error(errorText(payload, tr('عوض کردن رمز انجام نشد.', 'Could not change the password.')))
    }
    onEnter(payload.access_token, payload.display_name, payload.refresh_token ?? null)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (sent) await reset()
      else await sendCode()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : tr('انجام نشد', 'Failed'))
    }
    setBusy(false)
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={tr('بازیابی رمز', 'Reset your password')}>
      {smsReady === false ? (
        <div className="sheet-form">
          <p className="quiet">
            {tr(
              'بازیابی رمز با کد پیامکی انجام می‌شود که فعلاً روی این سرور فعال نیست. اگر رمزت یادت نیست، از صفحهٔ پشتیبانی پروژه پیام بده.',
              'Password reset works by text message, which is not switched on for this server yet. Message the project’s support page if you cannot remember your password.',
            )}
          </p>
          <a className="btn btn-accent btn-block" href="https://github.com/MoeinSp/SmartPantry/issues" target="_blank" rel="noreferrer">
            {tr('صفحهٔ پشتیبانی', 'Support page')}
          </a>
          <Button tone="ghost" block onClick={onClose}>
            {tr('بستن', 'Close')}
          </Button>
        </div>
      ) : (
        <form className="sheet-form gate-reset" onSubmit={(event) => void submit(event)}>
          <p className="quiet">
            {sent
              ? tr('کدی که پیامک شد و رمز تازه را بنویس؛ بعد مستقیم وارد حسابت می‌شوی.', 'Type the texted code and your new password; you will be signed straight in.')
              : tr('شمارهٔ موبایلی که به حسابت وصل است را بنویس تا کد برایت پیامک شود. حساب‌هایی که فقط ایمیل دارند هنوز از این راه بازیابی نمی‌شوند.', 'Enter the mobile number on your account and we will text you a code. Email-only accounts cannot be reset this way yet.')}
          </p>
          <label className="field">
            <span>{tr('شمارهٔ موبایل', 'Mobile number')}</span>
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              disabled={sent}
              placeholder="09121234567"
            />
          </label>
          {sent ? (
            <>
              <label className="field">
                <span>{tr('کد پیامک', 'Texted code')}</span>
                <input value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={5} />
              </label>
              <label className="field">
                <span>{tr('رمز تازه (دست‌کم ۸ نویسه)', 'New password (8+ characters)')}</span>
                <input value={secret} onChange={(event) => setSecret(event.target.value)} type="password" autoComplete="new-password" dir="ltr" />
              </label>
              <button
                type="button"
                className="gate-resend"
                disabled={wait > 0 || busy}
                onClick={() => {
                  setError('')
                  setBusy(true)
                  sendCode()
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : tr('انجام نشد', 'Failed')))
                    .finally(() => setBusy(false))
                }}
              >
                {wait > 0 ? tr(`ارسال دوباره تا ${localDigits(String(wait))} ثانیه`, `Resend in ${wait}s`) : tr('ارسال دوبارهٔ کد', 'Send the code again')}
              </button>
            </>
          ) : null}
          {error ? <Status>{error}</Status> : null}
          <Button type="submit" tone="accent" block disabled={busy}>
            {busy ? tr('در حال بررسی…', 'Checking…') : sent ? tr('ذخیرهٔ رمز تازه و ورود', 'Save and sign in') : tr('فرستادن کد', 'Send code')}
          </Button>
        </form>
      )}
    </BottomSheet>
  )
}
