import { memo, startTransition, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LazyMotion, MotionConfig } from 'motion/react'
import { useLocation, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { checkForUpdate, installRelease, lookForUpdate, type Release } from './update'
import { endSession, saveSession, TOKEN_KEY } from './lib/api'
import { forgetPrefsSync, startPrefsSync, syncPrefs } from './lib/prefsSync'
import { startLiveSync } from './lib/liveSync'
import type { Tab, View } from './lib/types'
import { IconBag, IconBook, IconChevronLeft, IconDownload, IconFridge, IconGear, IconHome, IconSearch, IconShield, type Icon } from './lib/icons'
import { loadPrefs, savePrefs, subscribePrefs, usePrefs, type MotionChoice } from './prefs'
import { pathFromUrl, pathOf, stateOf, viewOf } from './lib/routes'
import { fetchMe, keys, type Me } from './lib/queries'
import { clearCache } from './lib/query'
import { clearOutbox, flush } from './lib/outbox'
import { hideSplash, isNative, setupNative, tap } from './lib/native'
import { GateView } from './views/GateView'
import { HomeView } from './views/HomeView'
import { Button, Status } from './components/ui'
import { IconButton } from './components/controls'
import { Dialog, ToastProvider } from './components/overlays'
import { NetworkBar } from './components/NetworkBar'
import { SearchSheet } from './components/SearchSheet'
import { PullToRefresh } from './components/PullToRefresh'
import { SettingsDrawer } from './components/SettingsDrawer'
import { lazyView, preloadViews } from './lib/lazyView'
import { tr } from './lib/i18n'

// Screens past the first one load on demand so the first paint stays small.
const HouseholdView = lazyView(() => import('./views/HouseholdView').then((m) => m.HouseholdView))
const LandingView = lazyView(() => import('./views/LandingView').then((m) => m.LandingView))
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
const AdminView = lazyView(() => import('./views/AdminView').then((m) => m.AdminView))

type RootName = 'home' | 'pantry' | 'recipes' | 'shopping'
const roots: readonly RootName[] = ['home', 'pantry', 'recipes', 'shopping']

function isRoot(view: View): view is { name: RootName } {
  return (roots as readonly string[]).includes(view.name)
}

function tabOf(view: View): Tab {
  if (['pantry', 'ingredients', 'stock', 'history', 'locations'].includes(view.name)) return 'pantry'
  if (['recipes', 'recipe', 'recipe-edit', 'cook'].includes(view.name)) return 'recipes'
  if (view.name === 'shopping') return 'shopping'
  if (view.name === 'confirm') return view.purpose === 'receipt' ? 'shopping' : 'pantry'
  return 'home'
}

/** کجا برمی‌گردیم وقتی فلش عقب را می‌زنند. */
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
      title={tr('به‌روزرسانی آماده است', 'Update available')}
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
  const unknown = parsed === null && !isAdminPath(location.pathname)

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

/** A callback whose identity never changes but which always runs the latest code. */
function useStable<A extends unknown[], R>(run: (...args: A) => R): (...args: A) => R {
  const ref = useRef(run)
  useLayoutEffect(() => {
    ref.current = run
  })
  return useCallback((...args: A) => ref.current(...args), [])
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

function whenIdle(run: () => void): () => void {
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
  if (idle) {
    const id = idle(run, { timeout: 2000 })
    return () => (globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id)
  }
  const id = setTimeout(run, 300)
  return () => clearTimeout(id)
}

/*
 * The four tab screens stay mounted once visited (and are mounted in the
 * background after start-up), so switching tabs only flips which one is
 * shown. memo() keeps them from re-rendering when the shell does.
 */
const RootScreen = memo(function RootScreen({ name, who, onOpen }: { name: RootName; who: string; onOpen: (view: View) => void }) {
  if (name === 'home') return <HomeView who={who} onOpen={onOpen} />
  if (name === 'pantry') return <PantryView onOpen={onOpen} />
  if (name === 'recipes') return <RecipesView onOpen={onOpen} />
  return <ShoppingView onOpen={onOpen} />
})

/** Every screen below the tabs: mounted while it is current, gone when left. */
function DeepScreen({ view, onOpen, onReplace }: { view: View; onOpen: (view: View) => void; onReplace: (view: View) => void }) {
  switch (view.name) {
    case 'ingredients':
      return <IngredientsView />
    case 'stock':
      return <StockDetailView id={view.id} onOpen={onOpen} />
    case 'history':
      return <HistoryView />
    case 'locations':
      return <LocationsView />
    case 'recipe':
      return <RecipeDetailView id={view.id} onOpen={onOpen} />
    case 'recipe-edit':
      return <RecipeEditView id={view.id} onOpen={onOpen} />
    case 'cook':
      return <CookingView id={view.id} servings={view.servings} onOpen={onOpen} />
    case 'planner':
      return <PlannerView onOpen={onOpen} />
    case 'assistant':
      return <AssistantView onOpen={onOpen} />
    case 'gallery':
      return <GalleryView />
    case 'household':
      return <HouseholdView initialCode={view.code} />
    case 'confirm':
      return <ConfirmView purpose={view.purpose} photoId={view.photoId} initialDrafts={view.drafts} note={view.note} onOpen={onReplace} />
    default:
      return null
  }
}

const TabBar = memo(function TabBar({ tab, onSelect }: { tab: Tab; onSelect: (item: (typeof tabItems)[number]) => void }) {
  // A touch switches on the way down (the finger is still on the glass);
  // keyboard and mouse switch on click.
  const touched = useRef(false)
  return (
    <nav className="tabbar" aria-label={tr('بخش‌ها', 'Sections')}>
      {tabItems.map((item) => {
        const Glyph = item.icon
        const current = tab === item.id
        return (
          <button
            key={item.id}
            type="button"
            className="tab"
            aria-current={current ? 'page' : undefined}
            onPointerDown={(event) => {
              if (event.pointerType !== 'touch') return
              touched.current = true
              onSelect(item)
            }}
            onClick={() => {
              if (touched.current) {
                touched.current = false
                return
              }
              onSelect(item)
            }}
          >
            <span className="tab-icon">
              <Glyph size={22} />
            </span>
            <span className="tab-label">{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
})

/** The admin panel lives at /admin, outside the app's tabs and drawer. */
/** The admin panel's door on the top bar; only accounts marked admin see it. */
function AdminShortcut({ onOpen }: { onOpen: () => void }) {
  const me = useQuery({ queryKey: keys.me, queryFn: fetchMe, staleTime: 5 * 60_000 })
  if (!me.data?.is_admin) return null
  return <IconButton icon={IconShield} label={tr('پنل مدیریت', 'Admin panel')} tone="accent" onClick={onOpen} />
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/')
}

function Shell() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const adminPath = useLocation().pathname
  const { view, setView, goBack } = useView()
  const [who, setWhoState] = useState(() => client.getQueryData<Me>(keys.me)?.display_name ?? readWho())
  // A saved token opens the app at once, on cached data; the session is checked
  // in the background, and a token the server refuses signs out from there.
  const [session, setSession] = useState<'in' | 'out'>(() => (localStorage.getItem(TOKEN_KEY) ? 'in' : 'out'))
  // Signed-out website visitors first see the public page; the Android app and
  // a /login link go straight to the sign-in form.
  const [gateOpen, setGateOpen] = useState(
    () => isNative || window.location.pathname === '/login' || isAdminPath(window.location.pathname),
  )
  const setWho = useStable((name: string) => {
    setWhoState(name)
    writeWho(name)
  })
  const [release, setRelease] = useState<Release | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')
  const onboarded = usePrefs().onboarded
  const [searching, setSearching] = useState(false)
  const screen = useRef<HTMLDivElement>(null)

  const drawerOpen = view.name === 'settings'
  // Under the drawer stays whatever screen it was opened over (home on a cold /settings link).
  const [base, setBase] = useState<View>(() => (drawerOpen ? { name: 'home' } : view))
  if (!drawerOpen && (stageKey(base) !== stageKey(view) || pathOf(base) !== pathOf(view))) setBase(view)
  const shown = drawerOpen ? base : view
  const stage = stageKey(shown)

  // Tab screens that have been mounted so far; the rest follow when the app is idle.
  const [mounted, setMounted] = useState<ReadonlySet<RootName>>(() => new Set(isRoot(shown) ? [shown.name] : ['home']))
  if (isRoot(shown) && !mounted.has(shown.name)) setMounted(new Set([...mounted, shown.name]))
  // The tab being laid out invisibly in the background, so its first show is cheap too.
  const [warming, setWarming] = useState<RootName | null>(null)
  const [drawerReady, setDrawerReady] = useState(drawerOpen)
  if (drawerOpen && !drawerReady) setDrawerReady(true)

  // Direction of the deep-screen transition, worked out when the screen changes.
  const [last, setLast] = useState({ stage, depth: depthOf(shown), direction: 0, moved: false })
  if (last.stage !== stage) {
    setLast({ stage, depth: depthOf(shown), direction: Math.sign(depthOf(shown) - last.depth), moved: true })
  }

  const open = useStable((next: View) => setView(next))
  const replace = useStable((next: View) => setView(next, true))
  const openSettings = useStable(() => {
    if (view.name !== 'settings') setView({ name: 'settings' })
  })
  const closeSettings = useStable(() => {
    if (view.name === 'settings') goBack()
  })
  const onBack = useStable(() => {
    if (searching) {
      setSearching(false)
      return true
    }
    // An open drawer is a /settings entry in history, so going back closes it first.
    return goBack()
  })
  const onUrl = useStable((url: string) => {
    const path = pathFromUrl(url)
    if (path) void navigate(path)
  })
  const selectTab = useStable((item: (typeof tabItems)[number]) => {
    if (tabOf(shown) === item.id && shown.name === item.go.name && !drawerOpen) {
      screen.current?.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    tap('light')
    setView(item.go)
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

  // The drawer, then search, then history: the Android back button closes the top-most thing.
  useEffect(() => setupNative({ onBack, onUrl }), [onBack, onUrl])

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
  }, [session, client, setWho])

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

  // After start-up, mount the other tabs (hidden) and the settings drawer one at a
  // time while the app is idle, so their first visit is a plain show.
  const signedIn = session === 'in' && onboarded
  useEffect(() => {
    if (!signedIn) return
    let cancel = () => {}
    const queue: Array<() => void> = [
      ...roots.map((name) => () =>
        startTransition(() => {
          setMounted((current) => (current.has(name) ? current : new Set([...current, name])))
          setWarming(name)
        }),
      ),
      () =>
        startTransition(() => {
          setWarming(null)
          setDrawerReady(true)
        }),
    ]
    const next = () => {
      const step = queue.shift()
      if (!step) return
      step()
      cancel = whenIdle(next)
    }
    cancel = whenIdle(next)
    return () => cancel()
  }, [signedIn])

  // Each tab keeps its own scroll position; deeper screens open at the top.
  const scrolls = useRef(new Map<string, number>())
  const lastStage = useRef(stage)
  useLayoutEffect(() => {
    const node = screen.current
    if (!node || lastStage.current === stage) return
    lastStage.current = stage
    node.scrollTop = isRoot(shown) ? (scrolls.current.get(stage) ?? 0) : 0
  }, [stage, shown])
  const rememberScroll = useStable(() => {
    if (screen.current && isRoot(shown)) scrolls.current.set(lastStage.current, screen.current.scrollTop)
  })

  const refresh = useStable(async () => {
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
    // Signing in on /admin stays on the panel.
    if (!isAdminPath(window.location.pathname)) setView({ name: 'home' }, true)
    setSession('in')
  }

  const logout = useStable(() => {
    void endSession()
    forgetPrefsSync()
    void forget()
    setWho('')
    setView({ name: 'home' }, true)
    setUpdateDismissed(false)
    setSession('out')
  })
  const openGallery = useStable(() => setView({ name: 'gallery' }))
  const openHousehold = useStable(() => setView({ name: 'household' }))
  const askUpdate = useStable(async () => {
    // Throws when the check fails, so Settings shows an error instead of "up to date".
    const found = await checkForUpdate()
    if (!found) return tr('همین نسخه آخر است.', 'You have the latest version.')
    setInstallError('')
    setRelease(found)
    setUpdateDismissed(false)
    return ''
  })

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

  if (session !== 'in' && !gateOpen) {
    return (
      <main className="gate-frame landing-frame">
        <Suspense fallback={<p className="brand gate-wait">SmartPantry</p>}>
          <LandingView
            onStart={() => {
              setGateOpen(true)
              window.scrollTo(0, 0)
            }}
          />
        </Suspense>
        {updateOffer}
      </main>
    )
  }

  if (session !== 'in') {
    return (
      <main className="gate-frame">
        <div className="screen gate-screen">
          <GateView onEnter={enter} onBack={isNative ? undefined : () => setGateOpen(false)} />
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

  if (isAdminPath(adminPath)) {
    return (
      <main className="admin-frame">
        <Suspense fallback={<p className="brand gate-wait">SmartPantry</p>}>
          <AdminView onExit={() => void navigate('/')} />
        </Suspense>
      </main>
    )
  }

  const back = backTo(shown)
  const tab = tabOf(shown)
  const rootShown = isRoot(shown)

  return (
    <main>
      <NetworkBar />
      <div className="screen" ref={screen} onScroll={rootShown ? rememberScroll : undefined}>
        <PullToRefresh target={screen} onRefresh={refresh} />
        <header className="topbar">
          {back ? (
            <button type="button" className="back head-back" onClick={() => goBack()}>
              <IconChevronLeft size={16} />
              {back.label}
            </button>
          ) : (
            <p className="brand">SmartPantry</p>
          )}

          {back ? null : (
            <span className="topbar-actions">
              <AdminShortcut onOpen={() => void navigate('/admin')} />
              <IconButton icon={IconSearch} label={tr('جستجو', 'Search')} onClick={() => setSearching(true)} />
              <IconButton icon={IconGear} label={tr('تنظیمات', 'Settings')} onClick={openSettings} />
            </span>
          )}
        </header>

        <Suspense fallback={<div className="stage-loading" aria-busy="true" />}>
          {roots.map((name) => {
            if (!mounted.has(name)) return null
            const active = rootShown && shown.name === name
            // Inactive tabs keep their rendering state (content-visibility: hidden in
            // CSS), so showing one again skips style and layout of the whole screen.
            return (
              <div
                key={name}
                className="stage"
                data-root={name}
                data-inactive={active ? undefined : ''}
                data-warm={!active && warming === name ? '' : undefined}
                aria-hidden={!active || undefined}
                inert={!active}
              >
                <RootScreen name={name} who={who} onOpen={open} />
              </div>
            )
          })}
          {rootShown ? null : (
            <div
              key={stage}
              className="stage stage-deep"
              data-enter={last.moved ? (last.direction < 0 ? 'back' : 'forward') : undefined}
            >
              <DeepScreen view={shown} onOpen={open} onReplace={replace} />
            </div>
          )}
        </Suspense>
      </div>

      <TabBar tab={tab} onSelect={selectTab} />

      <SettingsDrawer open={drawerOpen} enabled={!searching && shown.name !== 'cook'} onOpen={openSettings} onClose={closeSettings}>
        {drawerReady ? (
          <Suspense fallback={<div className="stage-loading" aria-busy="true" />}>
            <SettingsScreen
              who={who}
              onRename={setWho}
              onLogout={logout}
              onOpenGallery={openGallery}
              onOpenHousehold={openHousehold}
              onAskUpdate={askUpdate}
            />
          </Suspense>
        ) : null}
      </SettingsDrawer>

      <SearchSheet open={searching} onClose={() => setSearching(false)} onOpen={setView} />
      {updateOffer}
    </main>
  )
}

const SettingsScreen = memo(function SettingsScreen(props: {
  who: string
  onRename: (name: string) => void
  onLogout: () => void
  onOpenGallery: () => void
  onOpenHousehold: () => void
  onAskUpdate: () => Promise<string>
}) {
  return (
    <>
      <header className="drawer-head">
        <h1>{tr('تنظیمات', 'Settings')}</h1>
      </header>
      <SettingsView {...props} />
    </>
  )
})
