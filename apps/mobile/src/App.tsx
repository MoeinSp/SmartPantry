import { useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { installRelease, lookForUpdate, type Release } from './update'
import { dropSession, readJson, TOKEN_KEY } from './lib/api'
import type { Tab, View } from './lib/types'
import { IconBag, IconBook, IconChevronLeft, IconDownload, IconFridge, IconGear, IconHome, type Icon } from './lib/icons'
import { loadPrefs, subscribePrefs, type MotionChoice } from './prefs'
import { GateView } from './views/GateView'
import { HomeView } from './views/HomeView'
import { PantryView } from './views/PantryView'
import { IngredientsView } from './views/IngredientsView'
import { RecipesView } from './views/RecipesView'
import { RecipeDetailView } from './views/RecipeDetailView'
import { ShoppingView } from './views/ShoppingView'
import { SettingsView } from './views/SettingsView'
import { ConfirmView } from './views/ConfirmView'
import { GalleryView } from './views/GalleryView'
import { Button, Status } from './components/ui'
import { IconButton } from './components/controls'
import { Dialog, ToastProvider } from './components/overlays'

function tabOf(view: View): Tab {
  if (view.name === 'pantry' || view.name === 'ingredients') return 'pantry'
  if (view.name === 'recipes' || view.name === 'recipe') return 'recipes'
  if (view.name === 'shopping') return 'shopping'
  if (view.name === 'confirm') return view.purpose === 'receipt' ? 'shopping' : 'pantry'
  return 'home'
}

/** کجا برمیگردیم وقتی فلش عقب را میزنند. */
function backTo(view: View): { label: string; go: View } | null {
  if (view.name === 'recipe') return { label: 'دستورها', go: { name: 'recipes' } }
  if (view.name === 'ingredients') return { label: 'یخچال', go: { name: 'pantry' } }
  if (view.name === 'settings') return { label: 'خانه', go: { name: 'home' } }
  if (view.name === 'gallery') return { label: 'تنظیمات', go: { name: 'settings' } }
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

/** Top-level tab screens are depth 0; anything with a back arrow sits deeper. */
function depthOf(view: View): number {
  if (view.name === 'gallery') return 2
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

function Shell() {
  const [view, setViewRaw] = useState<View>({ name: 'home' })
  const [direction, setDirection] = useState(0)
  const [who, setWho] = useState('')
  const [session, setSession] = useState<'checking' | 'in' | 'out'>(() =>
    localStorage.getItem(TOKEN_KEY) ? 'checking' : 'out',
  )
  const [release, setRelease] = useState<Release | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')

  function setView(next: View) {
    setDirection(Math.sign(depthOf(next) - depthOf(view)))
    setViewRaw(next)
  }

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
    setViewRaw({ name: 'home' })
    setSession('in')
  }

  function logout() {
    dropSession()
    setWho('')
    setViewRaw({ name: 'home' })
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
              <IconButton icon={IconGear} label="تنظیمات" onClick={() => setView({ name: 'settings' })} />
            </span>
          ) : null}

          {view.name === 'settings' ? (
            <span className="topbar-actions">
              <span className="who">{who}</span>
            </span>
          ) : null}
        </header>

        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            className="stage"
            key={stage}
            custom={direction}
            variants={stageMotion}
            initial="enter"
            animate="center"
            exit="leave"
            transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.7 }}
          >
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
                onOpenGallery={() => setView({ name: 'gallery' })}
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
            {view.name === 'confirm' ? (
              <ConfirmView
                purpose={view.purpose}
                photoId={view.photoId}
                initialDrafts={view.drafts}
                note={view.note}
                onOpen={setView}
              />
            ) : null}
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
                if (!current) navigator.vibrate?.(8)
                setView(item.go)
              }}
            >
              <Glyph size={21} />
              {item.label}
            </motion.button>
          )
        })}
      </nav>

      {updateOffer}
    </main>
  )
}
