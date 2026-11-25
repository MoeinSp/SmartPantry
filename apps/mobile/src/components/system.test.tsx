import { useState } from 'react'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Avatar, Badge, EmptyState, ErrorState, IconButton, NumberStepper, SwipeRow, Tabs } from './controls'
import { BottomSheet, Dialog, ToastProvider } from './overlays'
import { useToast } from './toast'
import { IconPlus, IconTrash } from '../lib/icons'
import { initials } from '../lib/format'

describe('IconButton', () => {
  it('has an accessible name even without visible text', () => {
    render(<IconButton icon={IconPlus} label="افزودن" />)
    expect(screen.getByRole('button', { name: 'افزودن' })).toHaveAttribute('type', 'button')
  })
})

describe('Badge', () => {
  it('hides at zero and caps large counts', () => {
    const { rerender, container } = render(<Badge count={0} label="اعلان" />)
    expect(container).toBeEmptyDOMElement()
    rerender(<Badge count={240} label="اعلان" />)
    expect(screen.getByLabelText('اعلان')).toHaveTextContent('۹۹+')
  })
})

describe('Avatar', () => {
  it('shows initials and names the person', () => {
    expect(initials('')).toBe('?')
    expect(initials('مریم')).toBe('مر')
    render(<Avatar name="مریم احمدی" />)
    expect(screen.getByRole('img', { name: 'مریم احمدی' }).textContent).toContain('م')
  })
})

describe('NumberStepper', () => {
  function Harness() {
    const [value, setValue] = useState(1)
    return <NumberStepper value={value} onChange={setValue} label="تعداد" min={0} max={2} />
  }

  it('steps within bounds and disables at the edges', async () => {
    render(<Harness />)
    const more = screen.getByRole('button', { name: 'زیاد کردن تعداد' })
    const less = screen.getByRole('button', { name: 'کم کردن تعداد' })
    await userEvent.click(more)
    expect(more).toBeDisabled()
    await userEvent.click(less)
    await userEvent.click(less)
    expect(less).toBeDisabled()
  })
})

describe('Tabs', () => {
  function Harness() {
    const [value, setValue] = useState<'a' | 'b' | 'c'>('a')
    return (
      <Tabs
        value={value}
        onChange={setValue}
        label="بخشها"
        tabs={[
          { id: 'a', label: 'الف' },
          { id: 'b', label: 'ب' },
          { id: 'c', label: 'پ' },
        ]}
      />
    )
  }

  it('selects on click and moves with arrow keys in RTL order', async () => {
    render(<Harness />)
    const [a, b, c] = screen.getAllByRole('tab')
    expect(a).toHaveAttribute('aria-selected', 'true')
    expect(b).toHaveAttribute('tabindex', '-1')
    await userEvent.click(b)
    expect(b).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowLeft}')
    expect(c).toHaveAttribute('aria-selected', 'true')
    expect(c).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(a).toHaveAttribute('aria-selected', 'true')
  })
})

describe('EmptyState and ErrorState', () => {
  it('offers a call to action and a retry', async () => {
    const act1 = vi.fn()
    const retry = vi.fn()
    render(
      <>
        <EmptyState title="خالی" body="چیزی نیست" action={{ label: 'افزودن', onClick: act1 }} />
        <ErrorState body="سرور جواب نداد" onRetry={retry} />
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'افزودن' }))
    await userEvent.click(screen.getByRole('button', { name: /تلاش دوباره/ }))
    expect(act1).toHaveBeenCalledOnce()
    expect(retry).toHaveBeenCalledOnce()
    expect(screen.getByRole('alert')).toHaveTextContent('سرور جواب نداد')
  })
})

describe('SwipeRow', () => {
  it('keeps its action reachable without swiping', async () => {
    const onAction = vi.fn()
    render(
      <SwipeRow actionLabel="حذف" actionIcon={IconTrash} onAction={onAction}>
        <span>شیر</span>
      </SwipeRow>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'حذف' }))
    expect(onAction).toHaveBeenCalledOnce()
  })
})

describe('Dialog', () => {
  it('is labelled, focuses inside, and closes on Escape', async () => {
    const onClose = vi.fn()
    render(
      <Dialog open onClose={onClose} title="حذف شود؟" actions={<button type="button">بله</button>}>
        این کار برنمیگردد.
      </Dialog>,
    )
    expect(screen.getByRole('dialog', { name: 'حذف شود؟' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'بله' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('renders nothing when closed', () => {
    render(<Dialog open={false} onClose={() => {}} title="x" />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('BottomSheet', () => {
  it('has a close button and traps Tab inside', async () => {
    const onClose = vi.fn()
    render(
      <BottomSheet open onClose={onClose} title="افزودن کالا">
        <button type="button">ذخیره</button>
      </BottomSheet>,
    )
    const close = screen.getByRole('button', { name: 'بستن' })
    const save = screen.getByRole('button', { name: 'ذخیره' })
    expect(close).toHaveFocus()
    await userEvent.tab()
    expect(save).toHaveFocus()
    await userEvent.tab()
    expect(close).toHaveFocus()
    await userEvent.click(close)
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('Toast', () => {
  afterEach(() => vi.useRealTimers())

  function Trigger({ onUndo }: { onUndo: () => void }) {
    const toast = useToast()
    return (
      <button type="button" onClick={() => toast.undoable('کالا حذف شد', onUndo)}>
        حذف
      </button>
    )
  }

  it('shows an undo snackbar that runs the undo and hides itself later', async () => {
    const onUndo = vi.fn()
    render(
      <ToastProvider>
        <Trigger onUndo={onUndo} />
      </ToastProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'حذف' }))
    expect(screen.getByRole('status')).toHaveTextContent('کالا حذف شد')
    await userEvent.click(screen.getByRole('button', { name: 'برگرداندن' }))
    expect(onUndo).toHaveBeenCalledOnce()
  })

  it('dismisses itself after its duration', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(
      <ToastProvider>
        <Trigger onUndo={() => {}} />
      </ToastProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'حذف' }))
    expect(screen.getByText('کالا حذف شد')).toBeInTheDocument()
    await act(async () => {
      vi.advanceTimersByTime(6500)
    })
    await vi.waitFor(() => expect(screen.queryByText('کالا حذف شد')).toBeNull())
  })

  it('throws a clear error outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Trigger onUndo={() => {}} />)).toThrow(/ToastProvider/)
  })
})
