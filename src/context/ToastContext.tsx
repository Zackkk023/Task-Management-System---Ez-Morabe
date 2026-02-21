import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

type ToastType = 'success' | 'error' | 'info'

type ToastAction = {
  label: string
  onClick: () => void | Promise<void>
}

type ToastMessage = {
  id: string
  type: ToastType
  title: string
  description?: string
  durationMs: number
  action?: ToastAction
}

type PushToastInput = Omit<ToastMessage, 'id' | 'durationMs'> & {
  durationMs?: number
}

type ToastContextValue = {
  pushToast: (toast: PushToastInput) => void
  success: (title: string, description?: string) => void
  info: (title: string, description?: string) => void
  error: (title: string, options?: { description?: string; retry?: ToastAction }) => void
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined)

function toastId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `toast-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function getDuration(type: ToastType) {
  if (type === 'error') {
    return 6500
  }
  return 3500
}

type ToastProviderProps = {
  children: ReactNode
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const removeToast = useCallback((id: string) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }, [])

  const pushToast = useCallback((input: PushToastInput) => {
    const id = toastId()
    const durationMs = input.durationMs ?? getDuration(input.type)
    const toast: ToastMessage = {
      ...input,
      id,
      durationMs,
    }

    setToasts((previous) => [...previous, toast])
    window.setTimeout(() => {
      setToasts((previous) => previous.filter((item) => item.id !== id))
    }, durationMs)
  }, [])

  const success = useCallback(
    (title: string, description?: string) => {
      pushToast({ type: 'success', title, description })
    },
    [pushToast],
  )

  const info = useCallback(
    (title: string, description?: string) => {
      pushToast({ type: 'info', title, description })
    },
    [pushToast],
  )

  const error = useCallback(
    (title: string, options?: { description?: string; retry?: ToastAction }) => {
      pushToast({
        type: 'error',
        title,
        description: options?.description,
        action: options?.retry,
      })
    },
    [pushToast],
  )

  const value = useMemo(
    () => ({
      pushToast,
      success,
      info,
      error,
    }),
    [error, info, pushToast, success],
  )

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-viewport" aria-live="polite" aria-label="Notifications">
        {toasts.map((toast) => (
          <article key={toast.id} className={`toast-item toast-${toast.type}`} role="status">
            <div className="toast-content">
              <strong>{toast.title}</strong>
              {toast.description ? <p>{toast.description}</p> : null}
            </div>
            <div className="toast-actions">
              {toast.action ? (
                <button
                  type="button"
                  className="toast-action-button"
                  onClick={() => {
                    void toast.action?.onClick()
                    removeToast(toast.id)
                  }}
                >
                  {toast.action.label}
                </button>
              ) : null}
              <button
                type="button"
                className="toast-close-button"
                aria-label="Dismiss notification"
                onClick={() => removeToast(toast.id)}
              >
                Close
              </button>
            </div>
          </article>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used within ToastProvider')
  }
  return context
}
