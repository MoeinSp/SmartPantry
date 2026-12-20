import { tr } from '../lib/i18n'
import { BottomSheet } from './overlays'

/** The privacy policy, read inside the app (the page ships with the app, so it also opens offline). */
export function PrivacySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <BottomSheet open={open} onClose={onClose} title={tr('سیاست حریم خصوصی', 'Privacy policy')}>
      {open ? (
        <iframe className="privacy-frame" src={`${import.meta.env.BASE_URL}privacy.html`} title={tr('سیاست حریم خصوصی', 'Privacy policy')} />
      ) : null}
    </BottomSheet>
  )
}
