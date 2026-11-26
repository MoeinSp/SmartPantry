/*
 * Design-system controls: the small building blocks every screen is made of.
 * Styling lives in css/07-system.css and only reads design tokens.
 */
import { useId, useRef, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode, type SelectHTMLAttributes } from 'react'
import { motion, useReducedMotion, type PanInfo } from 'motion/react'
import { IconAlert, IconMinus, IconPlus, IconRefresh, type Icon } from '../lib/icons'
import { initials, toman } from '../lib/format'
import { tr } from '../lib/i18n'

type Tone = 'good' | 'warn' | 'accent' | 'ghost'

/* ---------- icon button ---------- */

export function IconButton({
  icon: Glyph,
  label,
  tone,
  size = 'md',
  className,
  type = 'button',
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: Icon
  /** Spoken name; icon-only buttons must have one. */
  label: string
  tone?: 'accent' | 'ghost'
  size?: 'sm' | 'md'
}) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={['icon-btn', className].filter(Boolean).join(' ')}
      data-tone={tone}
      data-size={size === 'md' ? undefined : size}
      {...rest}
    >
      <Glyph size={size === 'sm' ? 16 : 19} />
    </button>
  )
}

/* ---------- chip & badge ---------- */

export function Chip({ tone, children, icon: Glyph }: { tone?: Tone; children: ReactNode; icon?: Icon }) {
  return (
    <span className="chip" data-tone={tone}>
      {Glyph ? <Glyph size={12} /> : null}
      {children}
    </span>
  )
}

export function Badge({ count, tone = 'accent', label }: { count: number; tone?: Tone; label: string }) {
  if (count <= 0) return null
  return (
    <span className="badge" data-tone={tone} aria-label={label}>
      {count > 99 ? tr('۹۹+', '99+') : toman(String(count))}
    </span>
  )
}

/* ---------- card & list item ---------- */

export function Card({
  children,
  lip,
  pad = true,
  className,
}: {
  children: ReactNode
  lip?: boolean
  pad?: boolean
  className?: string
}) {
  return (
    <div className={['card', lip && 'card-lip', pad && 'card-pad', className].filter(Boolean).join(' ')}>{children}</div>
  )
}

export function ListItem({
  title,
  subtitle,
  leading,
  trailing,
  onClick,
}: {
  title: ReactNode
  subtitle?: ReactNode
  leading?: ReactNode
  trailing?: ReactNode
  onClick?: () => void
}) {
  const body = (
    <>
      {leading ? <span className="li-lead">{leading}</span> : null}
      <span className="li-body">
        <strong>{title}</strong>
        {subtitle ? <small>{subtitle}</small> : null}
      </span>
      {trailing ? <span className="li-trail">{trailing}</span> : null}
    </>
  )
  return onClick ? (
    <button type="button" className="list-item" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="list-item">{body}</div>
  )
}

/* ---------- avatar ---------- */

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className="avatar" data-size={size === 'md' ? undefined : size} role="img" aria-label={name || tr('کاربر', 'User')}>
      {initials(name)}
    </span>
  )
}

/* ---------- number stepper ---------- */

export function NumberStepper({
  value,
  onChange,
  label,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  unit,
}: {
  value: number
  onChange: (value: number) => void
  label: string
  min?: number
  max?: number
  step?: number
  unit?: string
}) {
  const clamp = (next: number) => Math.min(max, Math.max(min, Math.round(next * 1000) / 1000))
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={tr(`کم کردن ${label}`, `Decrease ${label}`)} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>
        <IconMinus size={16} />
      </button>
      <output aria-live="polite">
        {toman(String(value))}
        {unit ? <small> {unit}</small> : null}
      </output>
      <button type="button" aria-label={tr(`زیاد کردن ${label}`, `Increase ${label}`)} disabled={value >= max} onClick={() => onChange(clamp(value + step))}>
        <IconPlus size={16} />
      </button>
    </div>
  )
}

/* ---------- select ---------- */

export function Select({
  label,
  options,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; options: { value: string; label: string }[] }) {
  return (
    <label className="field select-field">
      <span>{label}</span>
      <select {...rest}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/* ---------- tabs ---------- */

export function Tabs<T extends string>({
  value,
  tabs,
  onChange,
  label,
  idBase,
}: {
  value: T
  tabs: { id: T; label: string; count?: number }[]
  onChange: (value: T) => void
  label: string
  /** Panels use `${idBase}-panel-${id}` as their id. */
  idBase?: string
}) {
  const fallback = useId()
  const base = idBase ?? fallback
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  function onKey(event: KeyboardEvent, index: number) {
    // RTL: the next tab sits to the left.
    const moves: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, Home: -index, End: tabs.length - 1 - index }
    const delta = moves[event.key]
    if (delta === undefined) return
    event.preventDefault()
    const next = (index + delta + tabs.length) % tabs.length
    refs.current[next]?.focus()
    onChange(tabs[next].id)
  }

  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab, index) => {
        const chosen = tab.id === value
        return (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[index] = node
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${tab.id}`}
            aria-selected={chosen}
            aria-controls={`${base}-panel-${tab.id}`}
            tabIndex={chosen ? 0 : -1}
            onKeyDown={(event) => onKey(event, index)}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
            {tab.count !== undefined ? <em>{toman(String(tab.count))}</em> : null}
          </button>
        )
      })}
    </div>
  )
}

/* ---------- empty & error states ---------- */

export function EmptyState({
  title,
  body,
  icon: Glyph,
  action,
}: {
  title: string
  body: string
  icon?: Icon
  action?: { label: string; onClick: () => void }
}) {
  return (
    <div className="state-card">
      {Glyph ? (
        <span className="state-glyph">
          <Glyph size={22} />
        </span>
      ) : null}
      <strong>{title}</strong>
      <p>{body}</p>
      {action ? (
        <button type="button" className="btn btn-accent" onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
    </div>
  )
}

export function ErrorState({
  title = tr('چیزی درست پیش نرفت', 'Something went wrong'),
  body,
  onRetry,
}: {
  title?: string
  body: string
  onRetry?: () => void
}) {
  return (
    <div className="state-card" data-tone="warn" role="alert">
      <span className="state-glyph">
        <IconAlert size={22} />
      </span>
      <strong>{title}</strong>
      <p>{body}</p>
      {onRetry ? (
        <button type="button" className="btn btn-ghost" onClick={onRetry}>
          <IconRefresh size={15} />
          {tr('تلاش دوباره', 'Try again')}
        </button>
      ) : null}
    </div>
  )
}

/* ---------- floating action button ---------- */

export function Fab({ icon: Glyph, label, onClick }: { icon: Icon; label: string; onClick: () => void }) {
  return (
    <button type="button" className="fab" aria-label={label} onClick={onClick}>
      <Glyph size={22} />
      <span>{label}</span>
    </button>
  )
}

/* ---------- swipeable row ---------- */

/** Swipe past this many px to run the row action. */
const SWIPE_THRESHOLD = 88

export function SwipeRow({
  children,
  actionLabel,
  actionIcon: Glyph,
  onAction,
}: {
  children: ReactNode
  actionLabel: string
  actionIcon: Icon
  onAction: () => void
}) {
  const reduce = useReducedMotion()

  function onDragEnd(_: unknown, info: PanInfo) {
    if (Math.abs(info.offset.x) >= SWIPE_THRESHOLD) onAction()
  }

  return (
    <div className="swipe-row">
      {/* The action stays reachable by keyboard and screen reader without swiping. */}
      <button type="button" className="swipe-action" onClick={onAction}>
        <Glyph size={18} />
        <span>{actionLabel}</span>
      </button>
      <motion.div
        className="swipe-face"
        drag={reduce ? false : 'x'}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.5}
        dragSnapToOrigin
        onDragEnd={onDragEnd}
      >
        {children}
      </motion.div>
    </div>
  )
}
