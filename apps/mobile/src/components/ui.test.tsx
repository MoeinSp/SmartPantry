import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Button, FloatField, Status, Toggle } from './ui'

describe('Button', () => {
  it('maps props to classes and defaults to type=button', () => {
    render(
      <Button tone="accent" block size="lg">
        ورود
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'ورود' })
    expect(button).toHaveClass('btn', 'btn-accent', 'btn-block', 'btn-lg')
    expect(button).toHaveAttribute('type', 'button')
  })
})

describe('Status', () => {
  it('announces its message', () => {
    render(<Status>خطا</Status>)
    expect(screen.getByRole('alert')).toHaveTextContent('خطا')
  })
})

describe('FloatField', () => {
  it('labels its input and keeps the placeholder the CSS relies on', () => {
    render(<FloatField label="ایمیل" type="email" />)
    const input = screen.getByLabelText('ایمیل')
    expect(input).toHaveAttribute('placeholder', ' ')
    expect(input).toHaveAttribute('type', 'email')
  })
})

describe('Toggle', () => {
  it('exposes aria-checked, which the switch styling keys on', async () => {
    const onChange = vi.fn()
    render(<Toggle on={false} label="صدا" hint="" onChange={onChange} />)
    const toggle = screen.getByRole('switch', { name: 'صدا' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(toggle)
    expect(onChange).toHaveBeenCalledWith(true)
  })
})
