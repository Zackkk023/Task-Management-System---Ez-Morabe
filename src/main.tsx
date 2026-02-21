import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import { initSentry, SentryErrorBoundary } from './lib/sentry'
import './style.css'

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
