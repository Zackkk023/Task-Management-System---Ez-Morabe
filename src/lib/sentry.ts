import * as Sentry from '@sentry/react'
import { setErrorCaptureHandler } from './observability'

const sentryDsn = import.meta.env.VITE_SENTRY_DSN
const environment = import.meta.env.VITE_APP_ENV ?? import.meta.env.MODE

export function initSentry() {
  if (!sentryDsn) {
    setErrorCaptureHandler(null)
    return
  }

  Sentry.init({
    dsn: sentryDsn,
    environment,
    tracesSampleRate: 0.2,
  })

  setErrorCaptureHandler((error, context) => {
    Sentry.captureException(error, {
      extra: context,
    })
  })
}

export const SentryErrorBoundary = Sentry.ErrorBoundary
