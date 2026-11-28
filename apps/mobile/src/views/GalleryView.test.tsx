import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ToastProvider } from '../components/overlays'
import { GalleryView } from './GalleryView'

function renderGallery() {
  return render(
    <ToastProvider>
      <GalleryView />
    </ToastProvider>,
  )
}

describe('GalleryView', () => {
  it('renders every section of the design system', () => {
    renderGallery()
    for (const heading of ['دکمه‌ها', 'برچسب‌ها', 'ورودی‌ها', 'کارت و فهرست', 'وضعیت‌ها', 'پوشش‌ها']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
  })

  it('opens and closes the demo dialog and sheet', async () => {
    const user = userEvent.setup()
    renderGallery()

    await user.click(screen.getByRole('button', { name: 'پنجره' }))
    expect(screen.getByRole('dialog', { name: 'پنجرهٔ نمونه' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'تأیید' }))
    // The exit animation keeps it mounted for a moment.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'پنجرهٔ نمونه' })).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'برگهٔ پایین' }))
    expect(screen.getByRole('dialog', { name: 'برگهٔ نمونه' })).toBeInTheDocument()
  })

  it('shows a toast', async () => {
    const user = userEvent.setup()
    renderGallery()
    await user.click(screen.getByRole('button', { name: 'پیام' }))
    expect(await screen.findByText('ذخیره شد')).toBeInTheDocument()
  })
})
