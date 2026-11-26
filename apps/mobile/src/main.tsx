import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import '@fontsource-variable/vazirmatn'
import './index.css'
import App from './App.tsx'
import { applyPrefs, loadPrefs, watchSystemTheme } from './prefs.ts'
import { persistOptions, queryClient } from './lib/query.ts'
import { watchStatusBar, wireQueries } from './lib/native.ts'
import { startErrorReporting } from './lib/errorReporting.ts'

void startErrorReporting()

applyPrefs(loadPrefs())
watchSystemTheme()
wireQueries()
watchStatusBar()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </PersistQueryClientProvider>
  </StrictMode>,
)
