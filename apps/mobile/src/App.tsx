import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { installRelease, lookForUpdate, type Release } from './update'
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

// Screens past the first one load on demand so the first paint stays small.
const HouseholdView = lazy(() => import('./views/HouseholdView').then((m) => ({ default: m.HouseholdView })))
const OnboardingView = lazy(() => import('./views/OnboardingView').then((m) => ({ default: m.OnboardingView })))
const PantryView = lazy(() => import('./views/PantryView').then((m) => ({ default: m.PantryView })))
const IngredientsView = lazy(() => import('./views/IngredientsView').then((m) => ({ default: m.IngredientsView })))
const StockDetailView = lazy(() => import('./views/StockDetailView').then((m) => ({ default: m.StockDetailView })))
const HistoryView = lazy(() => import('./views/HistoryView').then((m) => ({ default: m.HistoryView })))
const LocationsView = lazy(() => import('./views/LocationsView').then((m) => ({ default: m.LocationsView })))
const RecipesView = lazy(() => import('./views/RecipesView').then((m) => ({ default: m.RecipesView })))
const RecipeDetailView = lazy(() => import('./views/RecipeDetailView').then((m) => ({ default: m.RecipeDetailView })))
const RecipeEditView = lazy(() => import('./views/RecipeEditView').then((m) => ({ default: m.RecipeEditView })))
const CookingView = lazy(() => import('./views/CookingView').then((m) => ({ default: m.CookingView })))
const ShoppingView = lazy(() => import('./views/ShoppingView').then((m) => ({ default: m.ShoppingView })))
const SettingsView = lazy(() => import('./views/SettingsView').then((m) => ({ default: m.SettingsView })))
const ConfirmView = lazy(() => import('./views/ConfirmView').then((m) => ({ default: m.ConfirmView })))
const GalleryView = lazy(() => import('./views/GalleryView').then((m) => ({ default: m.GalleryView })))
const PlannerView = lazy(() => import('./views/PlannerView').then((m) => ({ default: m.PlannerView })))
const AssistantView = lazy(() => import('./views/AssistantView').then((m) => ({ default: m.AssistantView })))

function tabOf(view: View): Tab {
  if (['pantry', 'ingredients', 'stock', 'history', 'locations'].includes(view.name)) return 'pantry'
  if (['recipes', 'recipe', 'recipe-edit', 'cook'].includes(view.name)) return 'recipes'
  if (view.name === 'shopping') return 'shopping'
  if (view.name === 'confirm') return view.purpose === 'receipt' ? 'shopping' : 'pantry'
  return 'home'
}

/** کجا برمیگردیم وقتی فلش عقب را میزنند. */
function backTo(view: View): { label: string; go: View } | null {
  if (view.name === 'recipe') return { label: 'دستورها', go: { name: 'recipes' } }
  if (view.name === 'recipe-edit')
    return view.id === undefined
      ? { label: 'دستورها', go: { name: 'recipes' } }
      : { label: 'دستور', go: { name: 'recipe', id: view.id } }
  if (view.name === 'cook') return { label: 'دستور', go: { name: 'recipe', id: view.id } }
  if (view.name === 'ingredients' || view.name === 'stock' || view.name === 'history' || view.name === 'locations')
    return { label: 'یخچال', go: { name: 'pantry' } }
  if (view.name === 'settings') return { label: 'خانه', go: { name: 'home' } }
  if (view.name === 'gallery' || view.name === 'household') return { label: 'تنظیمات', go: { name: 'settings' } }
  if (view.name === 'planner' || view.name === 'assistant') return { label: 'خانه', go: { name: 'home' } }
  if (view.name === 'confirm') {
    return view.purpose === 'receipt'
      ? { label: 'خرید', go: { name: 'shopping' } }
      : { label: 'یخچال', go: { name: 'pantry' } }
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
  leave: (dir: number) => ({ opacity: 0, x: dir === 0 ? 0 : dir > 0 ? 20 : -20 }),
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
      title="بهروزرسانی آماده است"
      actions={
        <>
          <Button tone="plain" onClick={onLater} disabled={busy}>
            فعلاً نه
          </Button>
          <Button tone="accent" onClick={onInstall} disabled={busy}>
            <IconDownload size={16} />
            {busy ? 'در حال دریافت' : 'نصب'}
          </Button>
        </>
      }
    >
      <p className="brand">نسخهٔ {release.versionName}</p>
      <p>{release.notes}</p>
      {error ? <Status>{error}</Status> : null}
    </Dialog>
  )
}

const tabItems: {
  id: Tab
  label: string
  icon: Icon
  go: View
}[] = [
  { id: 'home', label: 'خانه', icon: IconHome, go: { name: 'home' } },
  { id: 'pantry', label: 'یخچال', icon: IconFridge, go: { name: 'pantry' } },
  { id: 'recipes', label: 'دستورها', icon: IconBook, go: { name: 'recipes' } },
  { id: 'shopping', label: 'خرید', icon: IconBag, go: { name: 'shopping' } },
]

export default function App() {
  const motionChoice = useMotionChoice()
  return (
    <MotionConfig reducedMotion={motionChoice === 'reduce' ? 'always' : 'user'}>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </MotionConfig>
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

function Shell() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { view, setView, goBack } = useView()
  const [who, setWho] = useState(() => client.getQueryData<Me>(keys.me)?.display_name ?? '')
  const [session, setSession] = useState<'checking' | 'in' | 'out'>(() =>
    localStorage.getItem(TOKEN_KEY) ? 'checking' : 'out',
  )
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
  const [last, setLast] = useState({ stage, depth: depthOf(view), direction: 0 })
  if (last.stage !== stage) {
    setLast({ stage, depth: depthOf(view), direction: Math.sign(depthOf(view) - last.depth) })
  }

  useEffect(() => {
    handlers.current = { goBack, navigate, searching, closeSearch: () => setSearching(false) }
  })

  useEffect(() => {
    let active = true
    lookForUpdate().then((found) => {
      if (active) setRelease(found)
    })
    return () => {
      active = false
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
    if (session !== 'checking') hideSplash()
  }, [session])

  useEffect(() => {
    const onDrop = () => setSession('out')
    window.addEventListener('smartpantry-session', onDrop)
    return () => window.removeEventListener('smartpantry-session', onDrop)
  }, [])

  useEffect(() => {
    if (session !== 'checking') return
    let active = true
    client
      .fetchQuery({ queryKey: keys.me, queryFn: fetchMe, staleTime: 0 })
      .then((me) => {
        if (!active) return
        setWho(me.display_name)
        setSession('in')
      })
      .catch(() => {
        // Offline: keep the saved session and the last name we knew.
        if (!active) return
        setWho(client.getQueryData<Me>(keys.me)?.display_name ?? '')
        setSession(localStorage.getItem(TOKEN_KEY) ? 'in' : 'out')
      })
    return () => {
      active = false
    }
  }, [session, client])

  useEffect(() => {
    if (session !== 'in') return
    const stop = startPrefsSync()
    const stopLive = startLiveSync(client)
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
              <IconButton icon={IconSearch} label="جستجو" onClick={() => setSearching(true)} />
              {view.name === 'home' ? (
                <IconButton icon={IconGear} label="تنظیمات" onClick={() => setView({ name: 'settings' })} />
              ) : null}
            </span>
          )}
        </header>

        <AnimatePresence mode="wait" initial={false} custom={last.direction}>
          <motion.div
            className="stage"
            key={stage}
            custom={last.direction}
            variants={stageMotion}
            initial="enter"
            animate="center"
            exit="leave"
            transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.7 }}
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
                  const found = await lookForUpdate()
                  if (!found) return 'همین نسخه آخر است.'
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
          </motion.div>
        </AnimatePresence>
      </div>

      <nav className="tabbar">
        {tabItems.map((item) => {
          const Glyph = item.icon
          const current = tab === item.id
          return (
            <motion.button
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
            </motion.button>
          )
        })}
      </nav>

      <SearchSheet open={searching} onClose={() => setSearching(false)} onOpen={setView} />
      {updateOffer}
    </main>
  )
}
