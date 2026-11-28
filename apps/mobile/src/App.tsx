import { Suspense, useEffect, useRef, useState } from 'react'
import { LazyMotion, MotionConfig, m } from 'motion/react'
import { useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { checkForUpdate, installRelease, lookForUpdate, type Release } from './update'
import { endSession, saveSession, TOKEN_KEY } from './lib/api'
import { forgetPrefsSync, startPrefsSync, syncPrefs } from './lib/prefsSync'
import { startLiveSync } from './lib/liveSync'
import type { Tab, View } from './lib/types'
import { IconBag, IconBook, IconChevronLeft, IconDownload, IconFridge, IconGear, IconHome, IconSearch, type Icon } from './lib/icons'
import { loadPrefs, savePrefs, subscribePrefs, usePrefs, type MotionChoice } from './prefs'
import { pathFromUrl, pathOf, stateOf, viewOf } from './lib/routes'
import { fetchMe, keys, type Me } from './lib/queries'
import { clearCache } from './lib/query'
import { clearOutbox, flush } from './lib/outbox'
import { hideSplash, setupNative, tap } from './lib/native'
import { GateView } from './views/GateView'
import { HomeView } from './views/HomeView'
import { Button, Status } from './components/ui'
import { IconButton } from './components/controls'
import { Dialog, ToastProvider } from './components/overlays'
import { NetworkBar } from './components/NetworkBar'
import { SearchSheet } from './components/SearchSheet'
import { PullIndicator, usePullToRefresh } from './components/PullToRefresh'
import { lazyView, preloadViews } from './lib/lazyView'
import { tr } from './lib/i18n'

// Screens past the first one load on demand so the first paint stays small.
const HouseholdView = lazyView(() => import('./views/HouseholdView').then((m) => m.HouseholdView))
const OnboardingView = lazyView(() => import('./views/OnboardingView').then((m) => m.OnboardingView))
const PantryView = lazyView(() => import('./views/PantryView').then((m) => m.PantryView))
const IngredientsView = lazyView(() => import('./views/IngredientsView').then((m) => m.IngredientsView))
const StockDetailView = lazyView(() => import('./views/StockDetailView').then((m) => m.StockDetailView))
const HistoryView = lazyView(() => import('./views/HistoryView').then((m) => m.HistoryView))
const LocationsView = lazyView(() => import('./views/LocationsView').then((m) => m.LocationsView))
const RecipesView = lazyView(() => import('./views/RecipesView').then((m) => m.RecipesView))
const RecipeDetailView = lazyView(() => import('./views/RecipeDetailView').then((m) => m.RecipeDetailView))
const RecipeEditView = lazyView(() => import('./views/RecipeEditView').then((m) => m.RecipeEditView))
const CookingView = lazyView(() => import('./views/CookingView').then((m) => m.CookingView))
const ShoppingView = lazyView(() => import('./views/ShoppingView').then((m) => m.ShoppingView))
const SettingsView = lazyView(() => import('./views/SettingsView').then((m) => m.SettingsView))
const ConfirmView = lazyView(() => import('./views/ConfirmView').then((m) => m.ConfirmView))
const GalleryView = lazyView(() => import('./views/GalleryView').then((m) => m.GalleryView))
const PlannerView = lazyView(() => import('./views/PlannerView').then((m) => m.PlannerView))
const AssistantView = lazyView(() => import('./views/AssistantView').then((m) => m.AssistantView))

function tabOf(view: View): Tab {
  if (['pantry', 'ingredients', 'stock', 'history', 'locations'].includes(view.name)) return 'pantry'
  if (['recipes', 'recipe', 'recipe-edit', 'cook'].includes(view.name)) return 'recipes'
  if (view.name === 'shopping') return 'shopping'
  if (view.name === 'confirm') return view.purpose === 'receipt' ? 'shopping' : 'pantry'
  return 'home'
}

/** کجا برمیگردیم وقتی فلش عقب را میزنند. */
function backTo(view: View): { label: string; go: View } | null {
  if (view.name === 'recipe') return { label: tr('دستورها', 'Recipes'), go: { name: 'recipes' } }
  if (view.name === 'recipe-edit')
    return view.id === undefined
      ? { label: tr('دستورها', 'Recipes'), go: { name: 'recipes' } }
      : { label: tr('دستور', 'Recipe'), go: { name: 'recipe', id: view.id } }
  if (view.name === 'cook') return { label: tr('دستور', 'Recipe'), go: { name: 'recipe', id: view.id } }
  if (view.name === 'ingredients' || view.name === 'stock' || view.name === 'history' || view.name === 'locations')
    return { label: tr('یخچال', 'Fridge'), go: { name: 'pantry' } }
  if (view.name === 'settings') return { label: tr('خانه', 'Home'), go: { name: 'home' } }
  if (view.name === 'gallery' || view.name === 'household') return { label: tr('تنظیمات', 'Settings'), go: { name: 'settings' } }
  if (view.name === 'planner' || view.name === 'assistant') return { label: tr('خانه', 'Home'), go: { name: 'home' } }
  if (view.name === 'confirm') {
    return view.purpose === 'receipt'
      ? { label: tr('خرید', 'Shopping'), go: { name: 'shopping' } }
      : { label: tr('یخچال', 'Fridge'), go: { name: 'pantry' } }
  }
  return null
}

function stageKey(view: View): string {
  if (view.name === 'recipe') return `recipe-${view.id}`
  if (view.name === 'recipe-edit') return `recipe-edit-${view.id ?? 'new'}`
  if (view.name === 'cook') return `cook-${view.id}`
  if (view.name === 'stock') return `stock-${view.id}`
  if (view.name === 'confirm') return `confirm-${view.purpose}-${view.photoId}`
  return view.name
}

/** Top-level tab screens are depth 0; anything with a back arrow sits deeper. */
function depthOf(view: View): number {
  if (view.name === 'gallery' || view.name === 'household' || view.name === 'cook' || view.name === 'recipe-edit') return 2
  return backTo(view) ? 1 : 0
}

/** Follows the in-app «حرکت» setting as well as the system preference. */
function useMotionChoice(): MotionChoice {
  const [choice, setChoice] = useState<MotionChoice>(() => loadPrefs().motion)
  useEffect(() => subscribePrefs(() => setChoice(loadPrefs().motion)), [])
  return choice
}

/*
 * Page transition. Going deeper the new screen slides in from the left
 * (forward in RTL); going back it comes from the right. Tab switches fade.
 */
const stageMotion = {
  enter: (dir: number) => ({ opacity: 0, x: dir === 0 ? 0 : dir > 0 ? -28 : 28, y: dir === 0 ? 8 : 0 }),
  center: { opacity: 1, x: 0, y: 0 },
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
    <Dialog
      open
      onClose={busy ? () => {} : onLater}
      title={tr('بهروزرسانی آماده است', 'Update available')}
      actions={
        <>
          <Button tone="plain" onClick={onLater} disabled={busy}>
            {tr('فعلاً نه', 'Not now')}
          </Button>
          <Button tone="accent" onClick={onInstall} disabled={busy}>
            <IconDownload size={16} />
            {busy ? tr('در حال دریافت', 'Downloading') : tr('نصب', 'Install')}
          </Button>
        </>
      }
    >
      <p className="brand">
        {tr('نسخهٔ', 'Version')} {release.versionName}
      </p>
      <p>{release.notes}</p>
      {error ? <Status>{error}</Status> : null}
    </Dialog>
  )
}

const tabItems: {
  id: Tab
  /** Read during render, so it follows the current language. */
  readonly label: string
  icon: Icon
  go: View
}[] = [
  tabItem('home', ['خانه', 'Home'], IconHome, { name: 'home' }),
  tabItem('pantry', ['یخچال', 'Fridge'], IconFridge, { name: 'pantry' }),
  tabItem('recipes', ['دستورها', 'Recipes'], IconBook, { name: 'recipes' }),
  tabItem('shopping', ['خرید', 'Shopping'], IconBag, { name: 'shopping' }),
]

function tabItem(id: Tab, label: [string, string], icon: Icon, go: View) {
  return {
    id,
    get label() {
      return tr(...label)
    },
    icon,
    go,
  }
}

// Animation features load after the first paint; see lib/motionFeatures.ts.
const loadMotionFeatures = () => import('./lib/motionFeatures').then((module) => module.default)

export default function App() {
  const motionChoice = useMotionChoice()
  // Strings are picked with tr() during render, so a language switch remounts
  // the shell to redraw every screen in the new language.
  const language = usePrefs().language
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion={motionChoice === 'reduce' ? 'always' : 'user'}>
        <ToastProvider>
          <Shell key={language} />
        </ToastProvider>
      </MotionConfig>
    </LazyMotion>
  )
}

/** The current screen comes from the URL; unknown paths fall back to home. */
function useView(): { view: View; setView: (next: View, replace?: boolean) => void; goBack: () => boolean } {
  const location = useLocation()
  const navigate = useNavigate()
  const parsed = viewOf(location.pathname, location.state)
  const view: View = parsed ?? { name: 'home' }
  const unknown = parsed === null

  useEffect(() => {
    if (unknown) void navigate('/', { replace: true })
  }, [unknown, navigate])

  function setView(next: View, replace = false) {
    const path = pathOf(next)
    if (path === location.pathname && !replace && next.name !== 'confirm') return
    void navigate(path, { state: stateOf(next), replace })
  }

  /** Back through history when there is any, else up to the parent screen. */
  function goBack(): boolean {
    const index = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (index > 0) {
      void navigate(-1)
      return true
    }
    const parent = backTo(view)
    if (parent) {
      setView(parent.go, true)
      return true
    }
    return false
  }

  return { view, setView, goBack }
}

/** The account name, kept on the device so a cold start can show it before the network answers. */
const WHO_KEY = 'smartpantry.who'

function readWho(): string {
  try {
    return localStorage.getItem(WHO_KEY) ?? ''
  } catch {
    return ''
  }
}

function writeWho(name: string) {
  try {
    if (name) localStorage.setItem(WHO_KEY, name)
    else localStorage.removeItem(WHO_KEY)
  } catch {
    // Storage full or blocked: the name just loads from the server next time.
  }
}

function Shell() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { view, setView, goBack } = useView()
  const [who, setWhoState] = useState(() => client.getQueryData<Me>(keys.me)?.display_name ?? readWho())
  // A saved token opens the app at once, on cached data; the session is checked
  // in the background, and a token the server refuses signs out from there.
  const [session, setSession] = useState<'in' | 'out'>(() => (localStorage.getItem(TOKEN_KEY) ? 'in' : 'out'))
  const setWho = (name: string) => {
    setWhoState(name)
    writeWho(name)
  }
  const [release, setRelease] = useState<Release | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')
  const onboarded = usePrefs().onboarded
  const [searching, setSearching] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const handlers = useRef({ goBack, navigate, searching, closeSearch: () => setSearching(false) })

  // Direction of the page transition, worked out when the screen changes.
  const stage = stageKey(view)
  // `moved` stays false until the first navigation, so the launch screen appears without a transition.
  const [last, setLast] = useState({ stage, depth: depthOf(view), direction: 0, moved: false })
  if (last.stage !== stage) {
    setLast({ stage, depth: depthOf(view), direction: Math.sign(depthOf(view) - last.depth), moved: true })
  }

  useEffect(() => {
    handlers.current = { goBack, navigate, searching, closeSearch: () => setSearching(false) }
  })

  useEffect(() => {
    // Check on launch and again whenever the app comes back to the foreground,
    // so a release published while the app sat in the background still shows.
    let active = true
    const look = () => {
      void lookForUpdate().then((found) => {
        if (active && found) setRelease((current) => (current?.versionCode === found.versionCode ? current : found))
      })
    }
    look()
    const onVisible = () => {
      if (document.visibilityState === 'visible') look()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(
    () =>
      setupNative({
        onBack: () => {
          if (handlers.current.searching) {
            handlers.current.closeSearch()
            return true
          }
          return handlers.current.goBack()
        },
        onUrl: (url) => {
          const path = pathFromUrl(url)
          if (path) void handlers.current.navigate(path)
        },
      }),
    [],
  )

  useEffect(() => {
    hideSplash()
  }, [])

  useEffect(() => {
    const onDrop = () => setSession('out')
    window.addEventListener('smartpantry-session', onDrop)
    return () => window.removeEventListener('smartpantry-session', onDrop)
  }, [])

  useEffect(() => {
    if (session !== 'in') return
    let active = true
    // Offline this fails and the last known name stays; a refused token drops the
    // session through the 'smartpantry-session' event instead.
    client
      .fetchQuery({ queryKey: keys.me, queryFn: fetchMe, staleTime: 0 })
      .then((me) => {
        if (active) setWho(me.display_name)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [session, client])

  useEffect(() => {
    if (session !== 'in') return
    const stop = startPrefsSync()
    const stopLive = startLiveSync(client)
    preloadViews()
    syncPrefs().catch(() => {})
    return () => {
      stop()
      stopLive()
    }
  }, [session, client])

  useEffect(() => {
    screen.current?.scrollTo(0, 0)
  }, [stage])

  const pull = usePullToRefresh(screen, async () => {
    await flush()
    await client.refetchQueries({ type: 'active' })
  })

  async function forget() {
    await Promise.all([clearCache(), clearOutbox()])
  }

  function enter(token: string, name: string, isNew = false, refresh: string | null = null) {
    void forget()
    forgetPrefsSync()
    saveSession(token, refresh)
    // A brand-new account gets the tour; an existing one keeps whatever its server prefs say.
    if (isNew) savePrefs({ ...loadPrefs(), onboarded: false })
    setWho(name)
    setView({ name: 'home' }, true)
    setSession('in')
  }

  function logout() {
    void endSession()
    forgetPrefsSync()
    void forget()
    setWho('')
    setView({ name: 'home' }, true)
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
              setInstallError(err instanceof Error && err.message ? err.message : tr('نصب انجام نشد', 'Install failed'))
            })
            .finally(() => setInstalling(false))
        }}
      />
    ) : null

  if (session !== 'in') {
    return (
      <main className="gate-frame">
        <div className="screen gate-screen">
          <GateView onEnter={enter} />
        </div>
        {updateOffer}
      </main>
    )
  }

  if (!onboarded) {
    return (
      <main className="gate-frame">
        <Suspense fallback={<p className="brand gate-wait">SmartPantry</p>}>
          <OnboardingView who={who} onDone={() => setView({ name: 'home' }, true)} />
        </Suspense>
      </main>
    )
  }

  const back = backTo(view)
  const tab = tabOf(view)

  return (
    <main>
      <NetworkBar />
      <div className="screen" ref={screen}>
        <PullIndicator {...pull} />
        <header className="topbar">
          {back ? (
            <button type="button" className="back head-back" onClick={() => goBack()}>
              <IconChevronLeft size={14} />
              {back.label}
            </button>
          ) : (
            <p className="brand">SmartPantry</p>
          )}

          {view.name === 'settings' ? (
            <span className="topbar-actions">
              <span className="who">{who}</span>
            </span>
          ) : back ? null : (
            <span className="topbar-actions">
              {view.name === 'home' ? <span className="who">{who}</span> : null}
              <IconButton icon={IconSearch} label={tr('جستجو', 'Search')} onClick={() => setSearching(true)} />
              {view.name === 'home' ? (
                <IconButton icon={IconGear} label={tr('تنظیمات', 'Settings')} onClick={() => setView({ name: 'settings' })} />
              ) : null}
            </span>
          )}
        </header>

        {/*
          The new screen mounts on the tap and fades in; the old one goes at once.
          (With an exit animation in "wait" mode the next screen, and its data
          requests, sat behind the old screen's exit on every switch.)
        */}
          <m.div
            className="stage"
            key={stage}
            custom={last.direction}
            variants={stageMotion}
            initial={last.moved ? 'enter' : false}
            animate="center"
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <Suspense fallback={<div className="stage-loading" aria-busy="true" />}>
            {view.name === 'home' ? <HomeView who={who} onOpen={setView} /> : null}
            {view.name === 'pantry' ? <PantryView onOpen={setView} /> : null}
            {view.name === 'ingredients' ? <IngredientsView /> : null}
            {view.name === 'stock' ? <StockDetailView id={view.id} onOpen={setView} /> : null}
            {view.name === 'history' ? <HistoryView /> : null}
            {view.name === 'locations' ? <LocationsView /> : null}
            {view.name === 'recipes' ? <RecipesView onOpen={setView} /> : null}
            {view.name === 'recipe' ? <RecipeDetailView id={view.id} onOpen={setView} /> : null}
            {view.name === 'recipe-edit' ? <RecipeEditView id={view.id} onOpen={setView} /> : null}
            {view.name === 'cook' ? <CookingView id={view.id} servings={view.servings} onOpen={setView} /> : null}
            {view.name === 'shopping' ? <ShoppingView onOpen={setView} /> : null}
            {view.name === 'planner' ? <PlannerView onOpen={setView} /> : null}
            {view.name === 'assistant' ? <AssistantView onOpen={setView} /> : null}
            {view.name === 'settings' ? (
              <SettingsView
                who={who}
                onRename={setWho}
                onLogout={logout}
                onOpenGallery={() => setView({ name: 'gallery' })}
                onOpenHousehold={() => setView({ name: 'household' })}
                onAskUpdate={async () => {
                  // Throws when the check fails, so Settings shows an error instead of "up to date".
                  const found = await checkForUpdate()
                  if (!found) return tr('همین نسخه آخر است.', 'You have the latest version.')
                  setInstallError('')
                  setRelease(found)
                  setUpdateDismissed(false)
                  return ''
                }}
              />
            ) : null}
            {view.name === 'gallery' ? <GalleryView /> : null}
            {view.name === 'household' ? <HouseholdView initialCode={view.code} /> : null}
            {view.name === 'confirm' ? (
              <ConfirmView
                purpose={view.purpose}
                photoId={view.photoId}
                initialDrafts={view.drafts}
                note={view.note}
                onOpen={(next) => setView(next, true)}
              />
            ) : null}
            </Suspense>
          </m.div>
      </div>

      <nav className="tabbar">
        {tabItems.map((item) => {
          const Glyph = item.icon
          const current = tab === item.id
          return (
            <m.button
              key={item.id}
              type="button"
              className="tab"
              aria-current={current ? 'page' : undefined}
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                if (current && view.name === item.go.name) {
                  screen.current?.scrollTo({ top: 0, behavior: 'smooth' })
                  return
                }
                tap('light')
                setView(item.go)
              }}
            >
              <Glyph size={21} />
              {item.label}
            </m.button>
          )
        })}
      </nav>

      <SearchSheet open={searching} onClose={() => setSearching(false)} onOpen={setView} />
      {updateOffer}
    </main>
  )
}
