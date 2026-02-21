import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useToast } from '../context/ToastContext'
import { supabase } from '../lib/supabaseClient'

export function LoginPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    setLoading(false)

    if (error) {
      toast.error(error.message, {
        retry: {
          label: 'Retry',
          onClick: async () => {
            const { error: retryError } = await supabase.auth.signInWithPassword({ email, password })
            if (retryError) {
              toast.error(retryError.message)
              return
            }
            toast.success('Logged in successfully.')
            navigate('/', { replace: true })
          },
        },
      })
      return
    }

    toast.success('Logged in successfully.')
    navigate('/', { replace: true })
  }

  return (
    <main className="auth-layout auth-layout-login">
      <section className="auth-card auth-card-login">
        <div className="auth-logo" aria-hidden="true">
          <svg viewBox="0 0 64 64" role="img" focusable="false">
            <rect x="10" y="12" width="44" height="40" rx="10" fill="#EAF3FF" />
            <rect x="18" y="22" width="22" height="4" rx="2" fill="#93C5FD" />
            <rect x="18" y="30" width="18" height="4" rx="2" fill="#BFDBFE" />
            <rect x="18" y="38" width="14" height="4" rx="2" fill="#DBEAFE" />
            <path d="M40 38L45 43L54 32" fill="none" stroke="#0B79D0" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        <header className="auth-header">
          <h1>Welcome back</h1>
          <p>Log in to continue managing your tasks.</p>
        </header>

        <form onSubmit={handleLogin} className="auth-form auth-form-login">
          <label htmlFor="login-email">Email</label>
          <div className="auth-input-shell">
            <span className="auth-input-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" role="img" focusable="false">
                <path d="M3 6.5h18v11H3z" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M3 7l9 6 9-6" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </span>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
              required
            />
          </div>

          <label htmlFor="login-password">Password</label>
          <div className="auth-input-shell">
            <span className="auth-input-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" role="img" focusable="false">
                <rect x="5.5" y="10.5" width="13" height="10" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M8 10.5V8a4 4 0 018 0v2.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </span>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              required
            />
          </div>

          <button type="submit" className="auth-submit-button" disabled={loading}>
            {loading ? 'Logging in...' : 'Login'}
          </button>
        </form>
        <p className="auth-footnote">
          Don&apos;t have an account? <Link to="/signup" className="auth-create-link">Create one</Link>
        </p>
      </section>
    </main>
  )
}
