import { useState } from 'react'
import { CheckCircle2, Loader2, MailWarning, RefreshCw } from 'lucide-react'

import {
  resendVerification,
  restoreSession,
} from '../../services/authService'
import { getErrorMessage } from '../../utils/apiError'

interface EmailVerificationBannerProps {
  email: string
  /** Called once the server confirms the email is verified. */
  onVerified: () => void
}

/**
 * Shown in the dashboard until the user's email address is verified.
 * Soft verification: the app stays usable; later modules may require
 * a verified email for sensitive actions.
 */
export default function EmailVerificationBanner({
  email,
  onVerified,
}: EmailVerificationBannerProps) {
  const [sending, setSending] = useState(false)
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const handleResend = async () => {
    setSending(true)
    setMessage('')
    setError('')

    try {
      const response = await resendVerification()

      if (response.already_verified) {
        onVerified()
        return
      }

      setMessage(response.message)
    } catch (err) {
      setError(getErrorMessage(err, 'Could not send the verification email.'))
    } finally {
      setSending(false)
    }
  }

  // After verifying in another tab or on a phone, fetch the latest
  // account status without reloading the page.
  const handleCheckAgain = async () => {
    setChecking(true)
    setMessage('')
    setError('')

    try {
      const response = await restoreSession()

      if (response.data.user.email_verified) {
        onVerified()
        return
      }

      setError('Your email is not verified yet. Please open the link in the email.')
    } catch (err) {
      setError(getErrorMessage(err, 'Could not check your verification status.'))
    } finally {
      setChecking(false)
    }
  }

  const busy = sending || checking

  return (
    <section
      role="status"
      className="mt-8 rounded-2xl border border-amber-400/20 bg-amber-500/[0.07] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <MailWarning size={22} className="mt-0.5 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold text-amber-200">Verify your email address</p>
            <p className="mt-1 text-sm leading-6 text-gray-400">
              We sent a verification link to{' '}
              <span className="text-gray-200">{email}</span>. The link is valid
              for 24 hours.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleCheckAgain()}
            disabled={busy}
            className="flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw size={15} className={checking ? 'animate-spin' : ''} />
            I've verified
          </button>

          <button
            type="button"
            onClick={() => void handleResend()}
            disabled={busy}
            className="flex items-center gap-2 rounded-lg bg-amber-500/90 px-4 py-2 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sending && <Loader2 size={15} className="animate-spin" />}
            {sending ? 'Sending...' : 'Resend email'}
          </button>
        </div>
      </div>

      {message && (
        <p className="mt-4 flex items-center gap-2 text-sm text-emerald-400">
          <CheckCircle2 size={16} />
          {message}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-400">
          {error}
        </p>
      )}
    </section>
  )
}