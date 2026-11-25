import { createContext, useContext } from 'react'

export type ToastTone = 'info' | 'good' | 'warn'

export type ToastInput = {
  message: string
  tone?: ToastTone
  /** A snackbar: shows an action button (usually «برگرداندن» / undo). */
  action?: { label: string; onAction: () => void }
  /** ms before it hides itself; snackbars with an action stay longer. */
  duration?: number
}

export type ToastItem = ToastInput & { id: number }

export type ToastApi = {
  show: (toast: ToastInput) => number
  dismiss: (id: number) => void
  /** Shorthand for a snackbar whose action undoes what just happened. */
  undoable: (message: string, onUndo: () => void) => number
}

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside <ToastProvider>')
  return api
}
