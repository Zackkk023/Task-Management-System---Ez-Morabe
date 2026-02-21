import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import { initSentry, SentryErrorBoundary } from './lib/sentry'
import './style.css'

const DYNAMIC_IMPORT_RELOAD_KEY = 'tm:dynamic-import-reload-at'
const DYNAMIC_IMPORT_RELOAD_COOLDOWN_MS = 15000

function hasDynamicImportError(message: string) {
  const normalized = message.toLowerCase()
  return (
    normalized.includes('failed to fetch dynamically imported module') ||
    normalized.includes('importing a module script failed') ||
    normalized.includes('error loading dynamically imported module')
  )
}

function toErrorMessage(value: unknown) {
  if (value instanceof Error) {
    return value.message
  }
  if (typeof value === 'string') {
    return value
  }
  return ''
}

function attemptRecoveryReload() {
  const now = Date.now()
  const previousAttempt = Number(sessionStorage.getItem(DYNAMIC_IMPORT_RELOAD_KEY) ?? 0)
  if (previousAttempt && now - previousAttempt < DYNAMIC_IMPORT_RELOAD_COOLDOWN_MS) {
    return
  }

  sessionStorage.setItem(DYNAMIC_IMPORT_RELOAD_KEY, String(now))
  window.location.reload()
}

window.addEventListener('error', (event) => {
  const message = `${event.message} ${toErrorMessage((event as ErrorEvent).error)}`.trim()
  if (hasDynamicImportError(message)) {
    attemptRecoveryReload()
  }
})

window.addEventListener('unhandledrejection', (event) => {
  const message = toErrorMessage(event.reason)
  if (hasDynamicImportError(message)) {
    attemptRecoveryReload()
  }
})

window.setTimeout(() => {
  sessionStorage.removeItem(DYNAMIC_IMPORT_RELOAD_KEY)
}, DYNAMIC_IMPORT_RELOAD_COOLDOWN_MS)

initSentry()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <SentryErrorBoundary fallback={<p className="status-message">Something went wrong. Reload the app.</p>}>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </SentryErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>,
)
