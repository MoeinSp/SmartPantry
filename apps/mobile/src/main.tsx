import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/vazirmatn'
import './index.css'
import App from './App.tsx'
import { applyPrefs, loadPrefs, watchSystemTheme } from './prefs.ts'

applyPrefs(loadPrefs())
watchSystemTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
