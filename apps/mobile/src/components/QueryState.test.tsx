import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryState } from './QueryState'

type Q = Parameters<typeof QueryState>[0]['queries'][number]

const query = (over: Partial<Q> = {}): Q => ({
  data: undefined,
  isError: false,
  fetchStatus: 'fetching',
  refetch: vi.fn(),
  ...over,
})

describe('QueryState', () => {
  it('renders nothing once every query has data', () => {
    const { container } = render(<QueryState queries={[query({ data: [] }), query({ data: 1 })]} errorBody="x" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows an error with a retry that refetches every query', () => {
    const a = query({ isError: true, fetchStatus: 'idle' })
    const b = query({ data: [] })
    render(<QueryState queries={[a, b]} errorBody="خطا در خواندن" />)
    expect(screen.getByText('خطا در خواندن')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button'))
    expect(a.refetch).toHaveBeenCalled()
    expect(b.refetch).toHaveBeenCalled()
  })

  it('explains the offline state when a query is paused with nothing cached', () => {
    render(<QueryState queries={[query({ fetchStatus: 'paused' })]} errorBody="x" />)
    expect(screen.getByText('آفلاین هستی')).toBeInTheDocument()
  })
})
