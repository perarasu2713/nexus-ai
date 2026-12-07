import { useState, type FormEvent } from 'react'
import { ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react'

import { requestPasswordReset } from '../../services/authService'
import { getErrorMessage } from '../../utils/apiError'

interface ForgotPasswordFormProps {
  initialEmail?: string
  onBack: () => void
}

export default function ForgotPasswordForm({
  initialEmail = '',
  onBack,
}: ForgotPasswordFormProps) {
  const [email, setEmail] = useState(initialEmail)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [sentMessage, setSentMessage] = useState('')

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const response = await requestPasswordReset(email.trim())
      setSentMessage(response.message)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <p className="text-sm font-medium tracking-widest text-violet-400">
        RESET PASSWORD
      </p>

      <h2 className="mt-3 text-3xl font-bold">Forgot your password?</h2>

      <p className="mt-3 text-sm text-gray-500">
        Enter your account email and we will send you a link to choose a
        new password.
      </p>

      {sentMessage ? (
        <div className="mt-8 space-y-6">
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm leading-6 text-emerald-400"
          >
            <CheckCircle2 size={18} className="mt-1 shrink-0" />
            <span>
              {sentMessage} The link is valid for 30 minutes. Check your
              spam folder if it does not arrive.
            </span>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 py-4 text-sm transition hover:bg-white/5"
          >
            <ArrowLeft size={16} />
            Back to sign in
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label htmlFor="reset-email" className="mb-2 block text-sm text-gray-300">
              Email Address
            </label>

            <div className="relative">
              <Mail
                size={18}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500"
              />

              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                autoFocus
                required
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-4 pl-12 pr-4 text-sm outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
              />
            </div>
          </div>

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
            {submitting ? 'Sending...' : 'Send reset link'}
          </button>

          <button
            type="button"
            onClick={onBack}
            className="flex w-full items-center justify-center gap-2 text-sm text-gray-400 transition hover:text-white"
          >
            <ArrowLeft size={16} />
            Back to sign in
          </button>
        </form>
      )}
    </div>
  )
}