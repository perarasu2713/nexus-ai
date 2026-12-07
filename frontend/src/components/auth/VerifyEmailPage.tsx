import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  Loader2,
} from 'lucide-react'

import { verifyEmail } from '../../services/authService'
import { getErrorMessage } from '../../utils/apiError'

/** Read the token from the URL fragment: /verify-email#token=... */
function readTokenFromHash(): string {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return params.get('token') ?? ''
}

const goToApp = () => {
  window.location.assign('/')
}

type Status = 'verifying' | 'verified' | 'failed'

export default function VerifyEmailPage() {
  const [token] = useState(readTokenFromHash)
  const [status, setStatus] = useState<Status>(token ? 'verifying' : 'failed')
  const [message, setMessage] = useState(
    token
      ? ''
      : 'This verification link is incomplete. Please open the link from your email again.'
  )

  // React StrictMode runs effects twice in development. The token is
  // single use, so make sure it is only sent once.
  const started = useRef(false)

  useEffect(() => {
    // Remove the token from the address bar and browser history.
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname)
    }

    if (!token || started.current) return
    started.current = true

    verifyEmail(token)
      .then((response) => {
        setStatus('verified')
        setMessage(response.message)
      })
      .catch((err) => {
        setStatus('failed')
        setMessage(getErrorMessage(err, 'Email verification failed.'))
      })
  }, [token])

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

        {status === 'verifying' && (
          <div role="status" className="flex items-center gap-3 text-sm text-gray-400">
            <Loader2 size={20} className="animate-spin text-violet-400" />
            Verifying your email address...
          </div>
        )}

        {status === 'verified' && (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={28} className="text-emerald-400" />
              <h1 className="text-2xl font-bold">Email verified</h1>
            </div>

            <p role="status" className="text-sm leading-6 text-gray-400">
              {message} You can now continue to NEXUS AI.
            </p>

            <button
              type="button"
              onClick={goToApp}
              className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-4 text-sm font-semibold transition hover:brightness-110"
            >
              Continue to NEXUS AI
            </button>
          </div>
        )}

        {status === 'failed' && (
          <div className="space-y-6">
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm leading-6 text-red-400"
            >
              <AlertCircle size={18} className="mt-1 shrink-0" />
              <span>
                {message} You can request a new link from the banner in your
                dashboard after signing in.
              </span>
            </div>

            <button
              type="button"
              onClick={goToApp}
              className="w-full rounded-xl bg-violet-600 py-4 text-sm font-semibold transition hover:bg-violet-500"
            >
              Go to NEXUS AI
            </button>
          </div>
        )}
      </div>
    </main>
  )
}