import { useState, type FormEvent } from 'react'
import { api, errorText } from '../lib/api'
import { IconEye } from '../lib/icons'

type Mode = 'login' | 'register'

/** ورود/ثبت‌نام: دیورامای آشپزخانهٔ شب و شیت کشویی. */
export function GateView({ onEnter }: { onEnter: (token: string, name: string) => void }) {
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const response = await fetch(api(mode === 'login' ? '/api/identity/login' : '/api/identity/register'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'login' ? { email, password } : { email, password, display_name: name }),
      })
      const payload = (await response.json().catch(() => ({}))) as {
        detail?: unknown
        access_token?: string
        display_name?: string
      }
      if (!response.ok || !payload.access_token || !payload.display_name) {
        throw new Error(errorText(payload, 'ورود انجام نشد'))
      }
      onEnter(payload.access_token, payload.display_name)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ورود انجام نشد')
      setBusy(false)
    }
  }

  return (
    <div className="screen gate-screen">
      <div className="stage-scene" aria-hidden="true">
        <div className="scene-world">
          <div className="scene-wall" />
          <div className="scene-plank" />
          <div className="scene-fridge">
            <span className="scene-fridge-handle" />
          </div>
          <div className="scene-jar" />
          <div className="scene-bowl" />
          <div className="scene-bottle" />
          <div className="scene-tomato" />
        </div>
        <div className="scene-motes" />
      </div>

      <form className="gate-sheet" onSubmit={submit}>
        <div className="gate-head">
          <h1>{mode === 'login' ? 'آشپزخانه‌ات منتظر است' : 'آشپزخانه‌ات را بساز'}</h1>
          <p className="lead">
            {mode === 'login'
              ? 'وارد شو تا ببینی چه داری و چه کم داری.'
              : 'حساب بساز و اولین عکس یخچال را بگیر.'}
          </p>
        </div>

        <div className="mode" data-mode={mode} role="tablist" aria-label="ورود یا ثبت‌نام">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login')
              setError('')
            }}
          >
            ورود
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => {
              setMode('register')
              setError('')
            }}
          >
            ثبت‌نام
          </button>
        </div>

        {mode === 'register' ? (
          <label className="float">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder=" "
              autoComplete="name"
              required
              minLength={2}
            />
            <span>نام</span>
          </label>
        ) : null}

        <label className="float">
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            placeholder=" "
            autoComplete="email"
            inputMode="email"
            dir="ltr"
            required
          />
          <span>ایمیل</span>
        </label>

        <label className="secret">
          <span className="float">
            <input
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type={shown ? 'text' : 'password'}
              placeholder=" "
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              dir="ltr"
              required
              minLength={8}
            />
            <span>رمز</span>
          </span>
          <button
            type="button"
            className="peek"
            aria-label={shown ? 'پنهان کردن رمز' : 'نمایش رمز'}
            onClick={() => setShown((current) => !current)}
          >
            <IconEye off={shown} />
          </button>
        </label>

        {error ? <p className="status">{error}</p> : null}

        <button type="submit" className="btn btn-accent btn-block btn-lg gate-submit" disabled={busy}>
          {busy ? 'در حال بررسی' : mode === 'login' ? 'ورود به آشپزخانه' : 'ساختن حساب'}
        </button>
      </form>
    </div>
  )
}