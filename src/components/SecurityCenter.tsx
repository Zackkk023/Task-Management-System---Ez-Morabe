import { useEffect, useState } from 'react'
import { useToast } from '../context/ToastContext'
import { supabase } from '../lib/supabaseClient'
import './SecurityCenter.css'

type MfaFactor = {
  id: string
  factor_type: string
  status: string
  friendly_name?: string | null
}

function formatDate(value?: string | null) {
  if (!value) {
    return 'Unknown'
  }
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

export function SecurityCenter() {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [mfaFactors, setMfaFactors] = useState<MfaFactor[]>([])
  const [pendingFactorId, setPendingFactorId] = useState<string | null>(null)
  const [qrCodeSvg, setQrCodeSvg] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null)
  const [lastSignInAt, setLastSignInAt] = useState<string | null>(null)

  const loadSecurityData = async () => {
    setLoading(true)
    try {
      const [factorResult, sessionResult, userResult] = await Promise.all([
        (supabase.auth.mfa as any).listFactors(),
        supabase.auth.getSession(),
        supabase.auth.getUser(),
      ])

      if (factorResult.error) {
        throw factorResult.error
      }
      if (sessionResult.error) {
        throw sessionResult.error
      }
      if (userResult.error) {
        throw userResult.error
      }

      const totpFactors = (factorResult.data?.totp ?? []) as MfaFactor[]
      const phoneFactors = (factorResult.data?.phone ?? []) as MfaFactor[]
      setMfaFactors([...totpFactors, ...phoneFactors])
      setSessionExpiresAt(
        sessionResult.data.session?.expires_at
          ? new Date(sessionResult.data.session.expires_at * 1000).toISOString()
          : null,
      )
      setLastSignInAt(userResult.data.user?.last_sign_in_at ?? null)
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void loadSecurityData(),
        },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadSecurityData()
  }, [])

  const handleEnrollTotp = async () => {
    setSaving(true)
    try {
      const { data, error } = await (supabase.auth.mfa as any).enroll({
        factorType: 'totp',
      })
      if (error) {
        throw error
      }

      const factorId = String(data?.id ?? '')
      const qr = String(data?.totp?.qr_code ?? '')
      if (!factorId || !qr) {
        throw new Error('Unable to initialize 2FA enrollment.')
      }

      setPendingFactorId(factorId)
      setQrCodeSvg(qr)
      setOtpCode('')
      toast.info('2FA enrollment created. Scan the QR code and verify.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleVerifyTotp = async () => {
    if (!pendingFactorId) {
      toast.error('No pending 2FA factor found.')
      return
    }
    if (!otpCode.trim()) {
      toast.error('Enter the 6-digit code from your authenticator app.')
      return
    }

    setSaving(true)
    try {
      const { data: challengeData, error: challengeError } = await (supabase.auth.mfa as any).challenge({
        factorId: pendingFactorId,
      })
      if (challengeError) {
        throw challengeError
      }

      const challengeId = String(challengeData?.id ?? '')
      if (!challengeId) {
        throw new Error('Failed to start 2FA verification challenge.')
      }

      const { error: verifyError } = await (supabase.auth.mfa as any).verify({
        factorId: pendingFactorId,
        challengeId,
        code: otpCode.trim(),
      })
      if (verifyError) {
        throw verifyError
      }

      setPendingFactorId(null)
      setQrCodeSvg(null)
      setOtpCode('')
      toast.success('Two-factor authentication enabled.')
      await loadSecurityData()
    } catch (error) {
      toast.error(getErrorMessage(error), {
        retry: {
          label: 'Retry',
          onClick: () => void handleVerifyTotp(),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  const handleUnenroll = async (factorId: string) => {
    const confirmed = window.confirm('Disable this 2FA factor?')
    if (!confirmed) {
      return
    }

    setSaving(true)
    try {
      const { error } = await (supabase.auth.mfa as any).unenroll({
        factorId,
      })
      if (error) {
        throw error
      }
      toast.success('2FA factor removed.')
      await loadSecurityData()
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleSignOutOthers = async () => {
    setSaving(true)
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' })
      if (error) {
        throw error
      }
      toast.success('Signed out other sessions.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleSignOutAll = async () => {
    const confirmed = window.confirm('Sign out from all devices including this one?')
    if (!confirmed) {
      return
    }

    setSaving(true)
    try {
      const { error } = await supabase.auth.signOut({ scope: 'global' })
      if (error) {
        throw error
      }
      toast.success('Signed out from all sessions.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="security-card" aria-label="Security center">
      <header className="security-header">
        <div>
          <h3>Security Center</h3>
          <p>Manage 2FA and session controls.</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => void loadSecurityData()}>
          Refresh security
        </button>
      </header>

      {loading ? <p className="status-message compact">Loading security info...</p> : null}

      {!loading ? (
        <>
          <div className="security-grid">
            <article className="security-section">
              <h4>Current Session</h4>
              <p>Expires: {formatDate(sessionExpiresAt)}</p>
              <p>Last sign in: {formatDate(lastSignInAt)}</p>
              <div className="security-actions">
                <button type="button" className="secondary-button" onClick={() => void handleSignOutOthers()} disabled={saving}>
                  Sign out other sessions
                </button>
                <button type="button" className="danger-button" onClick={() => void handleSignOutAll()} disabled={saving}>
                  Sign out all sessions
                </button>
              </div>
            </article>

            <article className="security-section">
              <h4>Two-Factor Authentication</h4>
              <button type="button" onClick={() => void handleEnrollTotp()} disabled={saving}>
                Enable Authenticator App (TOTP)
              </button>

              {qrCodeSvg ? (
                <div className="totp-setup">
                  <p>Scan this QR with Google Authenticator/Authy, then verify code.</p>
                  <img
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(qrCodeSvg)}`}
                    alt="TOTP QR code"
                  />
                  <div className="security-actions">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={8}
                      value={otpCode}
                      onChange={(event) => setOtpCode(event.target.value)}
                      placeholder="Enter 6-digit code"
                    />
                    <button type="button" onClick={() => void handleVerifyTotp()} disabled={saving}>
                      Verify 2FA
                    </button>
                  </div>
                </div>
              ) : null}

              <ul className="security-factor-list">
                {mfaFactors.map((factor) => (
                  <li key={factor.id} className="security-factor-item">
                    <div>
                      <strong>{factor.factor_type.toUpperCase()}</strong>
                      <p>Status: {factor.status}</p>
                    </div>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void handleUnenroll(factor.id)}
                      disabled={saving}
                    >
                      Remove
                    </button>
                  </li>
                ))}
                {mfaFactors.length === 0 ? <li className="task-empty">No 2FA factor enabled.</li> : null}
              </ul>
            </article>
          </div>
        </>
      ) : null}
    </section>
  )
}
