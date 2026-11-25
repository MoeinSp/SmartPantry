import { useEffect, useState } from 'react'
import { installRelease, lookForUpdate, type Release } from './update'
import { dropSession, readJson, TOKEN_KEY } from './lib/api'
import type { Tab, View } from './lib/types'
import { IconBag, IconBook, IconChevronLeft, IconDownload, IconFridge, IconHome } from './lib/icons'
import { GateView } from './views/GateView'
import { HomeView } from './views/HomeView'
import { PantryView } from './views/PantryView'
import { IngredientsView } from './views/IngredientsView'
import { RecipesView } from './views/RecipesView'
import { RecipeDetailView } from './views/RecipeDetailView'
import { ShoppingView } from './views/ShoppingView'
import { SettingsView } from './views/SettingsView'
import { ConfirmView } from './views/ConfirmView'

function tabOf(view: View): Tab {
  if (view.name === 'pantry' || view.name === 'ingredients') return 'pantry'
  if (view.name === 'recipes' || view.name === 'recipe') return 'recipes'
  if (view.name === 'shopping') return 'shopping'
  if (view.name === 'confirm') return view.purpose === 'receipt' ? 'shopping' : 'pantry'
  return 'home'
}

/** کجا برمی‌گردیم وقتی فلش عقب را می‌زنند. */
function backTo(view: View): { label: string; go: View } | null {
  if (view.name === 'recipe') return { label: 'دستورها', go: { name: 'recipes' } }
  if (view.name === 'ingredients') return { label: 'یخچال', go: { name: 'pantry' } }
  if (view.name === 'settings') return { label: 'خانه', go: { name: 'home' } }
  if (view.name === 'confirm') {
    return view.purpose === 'receipt'
      ? { label: 'خرید', go: { name: 'shopping' } }
      : { label: 'یخچال', go: { name: 'pantry' } }
  }
  return null
}

function stageKey(view: View): string {
  if (view.name === 'recipe') return `recipe-${view.id}`
  if (view.name === 'confirm') return `confirm-${view.purpose}-${view.photoId}`
  return view.name
}

function UpdateOffer({
  release,
  busy,
  error,
  onInstall,
  onLater,
}: {
  release: Release
  busy: boolean
  error: string
  onInstall: () => void
  onLater: () => void
}) {
  return (
    <div className="update-offer" role="dialog" aria-modal="true" aria-labelledby="update-title">
      <section className="update-card">
        <p className="brand flag">نسخهٔ {release.versionName}</p>
        <h2 id="update-title">
          <IconDownload size={19} /> به‌روزرسانی آماده است
        </h2>
        <p>{release.notes}</p>
        {error ? <p className="status">{error}</p> : null}
        <button type="button" className="gate-submit" onClick={onInstall} disabled={busy}>
          {busy ? 'در حال دریافت' : 'نصب'}
        </button>
        <button type="button" className="update-later" onClick={onLater} disabled={busy}>
          فعلاً نه
        </button>
      </section>
    </div>
  )
}

const tabItems: {
  id: Tab
  label: string
  icon: typeof IconHome
  go: View
}[] = [
  { id: 'home', label: 'خانه', icon: IconHome, go: { name: 'home' } },
  { id: 'pantry', label: 'یخچال', icon: IconFridge, go: { name: 'pantry' } },
  { id: 'recipes', label: 'دستورها', icon: IconBook, go: { name: 'recipes' } },
  { id: 'shopping', label: 'خرید', icon: IconBag, go: { name: 'shopping' } },
]

export default function App() {
  const [view, setView] = useState<View>({ name: 'home' })
  const [who, setWho] = useState('')
  const [session, setSession] = useState<'checking' | 'in' | 'out'>(() =>
    localStorage.getItem(TOKEN_KEY) ? 'checking' : 'out',
  )
  const [release, setRelease] = useState<Release | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')

  useEffect(() => {
    let active = true
    lookForUpdate().then((found) => {
      if (active) setRelease(found)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const onDrop = () => setSession('out')
    window.addEventListener('smartpantry-session', onDrop)
    return () => window.removeEventListener('smartpantry-session', onDrop)
  }, [])

  useEffect(() => {
    if (session !== 'checking') return
    let active = true
    readJson<{ display_name: string }>('/api/identity/me')
      .then((me) => {
        if (!active) return
        setWho(me.display_name)
        setSession('in')
      })
      .catch(() => {
        if (active) setSession(localStorage.getItem(TOKEN_KEY) ? 'in' : 'out')
      })
    return () => {
      active = false
    }
  }, [session])

  useEffect(() => {
    document.querySelector('.screen')?.scrollTo(0, 0)
  }, [view])

  function enter(token: string, name: string) {
    localStorage.setItem(TOKEN_KEY, token)
    setWho(name)
    setView({ name: 'home' })
    setSession('in')
  }

  function logout() {
    dropSession()
    setWho('')
    setView({ name: 'home' })
    setUpdateDismissed(false)
    setSession('out')
  }

  const updateOffer =
    release && !updateDismissed ? (
      <UpdateOffer
        release={release}
        busy={installing}
        error={installError}
        onLater={() => setUpdateDismissed(true)}
        onInstall={() => {
          setInstallError('')
          setInstalling(true)
          installRelease(release.apkUrl)
            .catch((err: unknown) => {
              setInstallError(err instanceof Error && err.message ? err.message : 'نصب انجام نشد')
            })
            .finally(() => setInstalling(false))
        }}
      />
    ) : null

  if (session !== 'in') {
    return (
      <main className="gate-frame">
        <div className="screen gate-screen">
          {session === 'checking' ? (
            <p className="brand gate-wait">SmartPantry</p>
          ) : (
            <GateView onEnter={enter} />
          )}
        </div>
        {updateOffer}
      </main>
    )
  }

  const back = backTo(view)
  const tab = tabOf(view)
  const stage = stageKey(view)

  return (
    <main>
      <div className="screen">
        <header className="topbar">
          {back ? (
            <button type="button" className="back head-back" onClick={() => setView(back.go)}>
              <IconChevronLeft size={14} />
              {back.label}
            </button>
          ) : (
            <p className="brand">SmartPantry</p>
          )}

          {view.name === 'home' ? (
            <span className="topbar-actions">
              <span className="who">{who}</span>
              <button type="button" className="text-action" onClick={() => setView({ name: 'settings' })}>
                تنظیمات
              </button>
            </span>
          ) : null}

          {view.name === 'settings' ? (
            <span className="topbar-actions">
              <span className="who">{who}</span>
            </span>
          ) : null}
        </header>

        <div className="stage" key={stage}>
          {view.name === 'home' ? <HomeView who={who} onOpen={setView} /> : null}
          {view.name === 'pantry' ? <PantryView onOpen={setView} /> : null}
          {view.name === 'ingredients' ? <IngredientsView /> : null}
          {view.name === 'recipes' ? <RecipesView onOpen={setView} /> : null}
          {view.name === 'recipe' ? <RecipeDetailView id={view.id} onOpen={setView} /> : null}
          {view.name === 'shopping' ? <ShoppingView onOpen={setView} /> : null}
          {view.name === 'settings' ? (
            <SettingsView
              who={who}
              onRename={setWho}
              onLogout={logout}
              onAskUpdate={async () => {
                const found = await lookForUpdate()
                if (!found) return 'همین نسخه آخر است.'
                setInstallError('')
                setRelease(found)
                setUpdateDismissed(false)
                return ''
              }}
            />
          ) : null}
          {view.name === 'confirm' ? (
            <ConfirmView
              purpose={view.purpose}
              photoId={view.photoId}
              initialDrafts={view.drafts}
              note={view.note}
              onOpen={setView}
            />
          ) : null}
        </div>
      </div>

      <nav className="tabbar">
        {tabItems.map((item) => {
          const Glyph = item.icon
          const current = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              className="tab"
              aria-current={current ? 'page' : undefined}
              onClick={() => setView(item.go)}
            >
              <Glyph size={21} />
              {item.label}
            </button>
          )
        })}
      </nav>

      {updateOffer}
    </main>
  )
}