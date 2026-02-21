type RequestLogLevel = 'info' | 'error'

export type RequestLogEntry = {
  id: string
  timestamp: string
  method: string
  url: string
  status: number | null
  durationMs: number
  ok: boolean
  level: RequestLogLevel
  message: string
}

type RequestListener = (logs: RequestLogEntry[]) => void
type ErrorCaptureFn = (error: unknown, context?: Record<string, unknown>) => void

const MAX_LOGS = 500
const logs: RequestLogEntry[] = []
const listeners = new Set<RequestListener>()
let captureFn: ErrorCaptureFn | null = null

function logId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function notifyListeners() {
  const snapshot = [...logs]
  for (const listener of listeners) {
    listener(snapshot)
  }
}

function appendLog(entry: RequestLogEntry) {
  logs.unshift(entry)
  if (logs.length > MAX_LOGS) {
    logs.length = MAX_LOGS
  }
  notifyListeners()
}

export function subscribeRequestLogs(listener: RequestListener) {
  listeners.add(listener)
  listener([...logs])
  return () => {
    listeners.delete(listener)
  }
}

export function getRequestLogs() {
  return [...logs]
}

export function clearRequestLogs() {
  logs.length = 0
  notifyListeners()
}

export function setErrorCaptureHandler(handler: ErrorCaptureFn | null) {
  captureFn = handler
}

export function captureError(error: unknown, context?: Record<string, unknown>) {
  if (captureFn) {
    captureFn(error, context)
    return
  }
  console.error('Captured error', error, context)
}

function formatUrl(input: RequestInfo | URL) {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.toString()
  }
  return input.url
}

export function observedFetch(baseFetch: typeof fetch): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method?.toUpperCase() ?? (typeof input !== 'string' && 'method' in input ? input.method : 'GET')
    const url = formatUrl(input)
    const startedAt = performance.now()

    try {
      const response = await baseFetch(input, init)
      const durationMs = Math.round(performance.now() - startedAt)
      appendLog({
        id: logId(),
        timestamp: new Date().toISOString(),
        method,
        url,
        status: response.status,
        durationMs,
        ok: response.ok,
        level: response.ok ? 'info' : 'error',
        message: response.ok ? 'Request completed.' : `Request failed (${response.status}).`,
      })
      return response
    } catch (error) {
      const durationMs = Math.round(performance.now() - startedAt)
      appendLog({
        id: logId(),
        timestamp: new Date().toISOString(),
        method,
        url,
        status: null,
        durationMs,
        ok: false,
        level: 'error',
        message: error instanceof Error ? error.message : 'Network request failed.',
      })
      captureError(error, { method, url, durationMs })
      throw error
    }
  }
}
