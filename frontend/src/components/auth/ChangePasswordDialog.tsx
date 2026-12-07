import { useEffect, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  X,
} from 'lucide-react'

import { changePassword } from '../../services/authService'
import { getErrorMessage } from '../../utils/apiError'
import { PASSWORD_HINT, validatePassword } from '../../utils/passwordPolicy'

interface ChangePasswordDialogProps {
  open: boolean
  onClose: () => void
}

const inputClass =
  'w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20'

export default function ChangePasswordDialog({
  open,
  onClose,
}: ChangePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  // Reset the form every time the dialog opens.
  useEffect(() => {
    if (open) {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setShowPasswords(false)
      setError('')
      setSuccess('')
    }
  }, [open])

  // Close with the Escape key.
  useEffect(() => {
    if (!open) return

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) onClose()
    }

    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, submitting, onClose])

  if (!open) return null

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    const policyError = validatePassword(newPassword)

    if (policyError) {
      setError(policyError)
      return
    }

    if (newPassword === currentPassword) {
      setError('New password must be different from the current password.')
      return
    }

    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.')
      return
    }

    setSubmitting(true)

    try {
      const response = await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      })

      setSuccess(response.message)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err) {
      setError(getErrorMessage(err, 'Password change failed.'))
    } finally {
      setSubmitting(false)
    }
  }

  const inputType = showPasswords ? 'text' : 'password'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101019] p-6 shadow-2xl shadow-violet-950/30"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-violet-500/10 p-2.5 text-violet-400">
              <KeyRound size={20} />
            </div>

            <div>
              <h2 id="change-password-title" className="text-lg font-semibold">
                Change password
              </h2>
              <p className="text-xs text-gray-500">
                You will stay signed in on this device only.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="rounded-lg p-1.5 text-gray-500 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        {success ? (
          <div className="space-y-5">
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-400"
            >
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
              {success}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-violet-600 py-3 text-sm font-semibold transition hover:bg-violet-500"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="current-password" className="mb-2 block text-sm text-gray-300">
                Current password
              </label>
              <input
                id="current-password"
                type={inputType}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                autoFocus
                required
                maxLength={128}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="new-password" className="mb-2 block text-sm text-gray-300">
                New password
              </label>
              <input
                id="new-password"
                type={inputType}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
                maxLength={72}
                aria-describedby="password-hint"
                className={inputClass}
              />
              <p id="password-hint" className="mt-1.5 text-xs text-gray-500">
                {PASSWORD_HINT}
              </p>
            </div>

            <div>
              <label htmlFor="confirm-password" className="mb-2 block text-sm text-gray-300">
                Confirm new password
              </label>
              <input
                id="confirm-password"
                type={inputType}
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

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="flex-1 rounded-xl border border-white/10 py-3 text-sm transition hover:bg-white/5 disabled:opacity-40"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-sm font-semibold transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 size={16} className="animate-spin" />}
                {submitting ? 'Saving...' : 'Change password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}