import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
} from 'lucide-react'

import { resetPassword } from '../../services/authService'
import { getErrorMessage } from '../../utils/apiError'
import { PASSWORD_HINT, validatePassword } from '../../utils/passwordPolicy'

/** Read the token from the URL fragment: /reset-password#token=... */
function readTokenFromHash(): string {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return params.get('token') ?? ''
}

const goToSignIn = () => {
  window.location.assign('/')
}

const inputClass =
  'w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-4 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20'

export default function ResetPasswordPage() {
  const [token] = useState(readTokenFromHash)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  // Remove the token from the address bar and browser history.
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    const policyError = validatePassword(newPassword)

    if (policyError) {
      setError(policyError)
      return
    }

    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.')
      return
    }

    setSubmitting(true)

    try {
      const response = await resetPassword(token, newPassword)
      setSuccess(response.message)
    } catch (err) {
      setError(getErrorMessage(err, 'Password reset failed.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#07070d] px-5 py-12 text-white">
      <div className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-violet-700/20 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-blue-700/20 blur-[130px]" />

      <div className="relative z-10 w-full max-w-md rounded-3xl border border-white/10 bg-[#101019]/90 p-8 shadow-2xl shadow-violet-950/30 sm:p-10">
        <div className="mb-8 flex items-center gap-3">
          <div className="rounded-xl border border-violet-400/20 bg-violet-500/10 p-2.5">
            <BrainCircuit size={24} className="text-violet-400" />
          </div>
          <div>
            <p className="font-bold tracking-wide">NEXUS AI</p>
            <p className="text-xs text-gray-500">Knowledge Intelligence</p>
          </div>
        </div>

        {!token ? (
          <div className="space-y-6">
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm leading-6 text-red-400"
            >
              <AlertCircle size={18} className="mt-1 shrink-0" />
              This reset link is incomplete. Please open the link from your
              email again, or request a new one.
            </div>

            <button
              type="button"
              onClick={goToSignIn}
              className="w-full rounded-xl bg-violet-600 py-4 text-sm font-semibold transition hover:bg-violet-500"
            >
              Go to sign in
            </button>
          </div>
        ) : success ? (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={28} className="text-emerald-400" />
              <h1 className="text-2xl font-bold">Password reset</h1>
            </div>

            <p role="status" className="text-sm leading-6 text-gray-400">
              {success} For your security, you have been signed out on all
              devices.
            </p>

            <button
              type="button"
              onClick={goToSignIn}
              className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-4 text-sm font-semibold transition hover:brightness-110"
            >
              Go to sign in
            </button>
          </div>
        ) : (
          <>
            <div className="mb-8">
              <div className="mb-3 flex items-center gap-2 text-violet-400">
                <KeyRound size={18} />
                <p className="text-sm font-medium tracking-widest">NEW PASSWORD</p>
              </div>
              <h1 className="text-3xl font-bold">Choose a new password</h1>
              <p className="mt-3 text-sm text-gray-500">{PASSWORD_HINT}</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="reset-new-password" className="mb-2 block text-sm text-gray-300">
                  New password
                </label>
                <input
                  id="reset-new-password"
                  type={showPasswords ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  autoFocus
                  required
                  maxLength={72}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="reset-confirm-password" className="mb-2 block text-sm text-gray-300">
                  Confirm new password
                </label>
                <input
                  id="reset-confirm-password"
                  type={showPasswords ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                  maxLength={72}
                  className={inputClass}
                />
              </div>

              <button
                type="button"
                onClick={() => setShowPasswords(!showPasswords)}
                className="flex items-center gap-2 text-xs text-gray-400 transition hover:text-white"
              >
                {showPasswords ? <EyeOff size={14} /> : <Eye size={14} />}
                {showPasswords ? 'Hide passwords' : 'Show passwords'}
              </button>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-4 text-sm font-semibold shadow-lg shadow-violet-900/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 size={18} className="animate-spin" />}
                {submitting ? 'Saving...' : 'Reset password'}
              </button>

              <button
                type="button"
                onClick={goToSignIn}
                className="w-full text-center text-sm text-gray-400 transition hover:text-white"
              >
                Back to sign in
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  )
}