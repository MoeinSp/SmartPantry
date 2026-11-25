import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { toman } from '../lib/format'

/* ---------- button ---------- */

type ButtonTone = 'accent' | 'ink' | 'ghost' | 'plain'

export function Button({
  tone,
  block,
  size,
  className,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: ButtonTone
  block?: boolean
  size?: 'lg'
}) {
  const classes = ['btn', tone && `btn-${tone}`, block && 'btn-block', size && `btn-${size}`, className]
    .filter(Boolean)
    .join(' ')
  return <button type={type} className={classes} {...rest} />
}

/* ---------- status line ---------- */

export function Status({ children }: { children: ReactNode }) {
  return (
    <p className="status" role="alert">
      {children}
    </p>
  )
}

/* ---------- floating-label field ---------- */

export function FloatField({
  label,
  as = 'label',
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string; as?: 'label' | 'span' }) {
  const Wrap = as
  return (
    <Wrap className="float">
      <input placeholder=" " {...input} />
      <span>{label}</span>
    </Wrap>
  )
}

/* ---------- ring gauge ---------- */

export function Ring({
  value,
  size = 'md',
}: {
  value: string | number
  size?: 'sm' | 'md' | 'lg'
}) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0))
  return (
    <span
      className="ring"
      data-size={size === 'md' ? undefined : size}
      style={{ ['--p' as string]: pct }}
      aria-hidden="true"
    >
      <b>{toman(String(Math.round(pct)))}</b>
    </span>
  )
}

/* ---------- meter ---------- */

export function Meter({
  value,
  tone,
}: {
  value: number
  tone?: 'good' | 'warn' | 'accent'
}) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <span className="meter" data-tone={tone} aria-hidden="true">
      <i style={{ width: `${pct}%` }} />
    </span>
  )
}

/* ---------- segmented control ---------- */

export function Segment<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T
  options: { id: T; label: string }[]
  onChange: (value: T) => void
  label?: string
  className?: string
}) {
  return (
    <div className={`segment${className ? ` ${className}` : ''}`} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={value === option.id ? 'chosen' : undefined}
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- choice · pills ---------- */

export function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { id: T; label: string }[]
  onChange: (value: T) => void
  label?: string
}) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- choice · colour swatches ---------- */

export function Swatches<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { id: T; label: string; demo: string }[]
  onChange: (value: T) => void
  label?: string
}) {
  return (
    <div className="choice swatches" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          aria-label={option.label}
          title={option.label}
          style={{ ['--swatch' as string]: option.demo }}
          onClick={() => onChange(option.id)}
        />
      ))}
    </div>
  )
}

/* ---------- toggle ---------- */

export function Toggle({
  on,
  label,
  hint,
  onChange,
}: {
  on: boolean
  label: string
  hint: string
  onChange: (value: boolean) => void
}) {
  return (
    <button
      type="button"
      className="toggle"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
    >
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <i aria-hidden="true" />
    </button>
  )
}

/* ---------- headings ---------- */

export function BlockHead({
  title,
  action,
  onAction,
}: {
  title: string
  action?: string
  onAction?: () => void
}) {
  return (
    <div className="block-head">
      <h2>{title}</h2>
      {action && onAction ? (
        <button type="button" className="more" onClick={onAction}>
          {action}
        </button>
      ) : null}
    </div>
  )
}

/* ---------- loading placeholders ---------- */

export function LoadingStack({ rows = 3 }: { rows?: number }) {
  return (
    <div className="loading-stack" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} className="skeleton" style={{ height: index === 0 ? 84 : 62 }} />
      ))}
    </div>
  )
}

/* ---------- empty state ---------- */

export function EmptyCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty-card">
      <strong>{title}</strong>
      <p>{body}</p>
    </div>
  )
}