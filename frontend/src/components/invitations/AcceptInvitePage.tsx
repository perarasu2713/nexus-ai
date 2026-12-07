import { useEffect, useState } from 'react'
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  Loader2,
  LogOut,
  UserPlus,
} from 'lucide-react'

import AuthPage from '../auth/AuthPage'
import { rememberWorkspace } from '../workspaces/WorkspaceSwitcher'
import {
  logoutUser,
  restoreSession,
  type AuthUser,
} from '../../services/authService'
import {
  acceptInvitation,
  previewInvitation,
  type InvitationPreview,
} from '../../services/invitationService'
import { getErrorMessage } from '../../utils/apiError'

/** Read the token from the URL fragment: /invite#token=... */
function readTokenFromHash(): string {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return params.get('token') ?? ''
}

const ROLE_TEXT: Record<string, string> = {
  admin: 'an admin',
  editor: 'an editor',
  viewer: 'a viewer',
}

type Stage =
  | 'loading'
  | 'invalid'
  | 'ready'
  | 'signing-in'
  | 'accepting'
  | 'accepted'

export default function AcceptInvitePage() {
  const [token] = useState(readTokenFromHash)
  const [stage, setStage] = useState<Stage>(token ? 'loading' : 'invalid')
  const [preview, setPreview] = useState<InvitationPreview | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [message, setMessage] = useState(
    token ? '' : 'This invitation link is incomplete. Please open it from your email again.'
  )
  const [error, setError] = useState('')

  // Remove the token from the address bar and history, then load the
  // invitation details and the current session (if any).
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname)
    }
    if (!token) return

    let cancelled = false

    void (async () => {
      try {
        const details = await previewInvitation(token)
        if (cancelled) return
        setPreview(details)
      } catch (err) {
        if (cancelled) return
        setMessage(getErrorMessage(err, 'This invitation is no longer valid.'))
        setStage('invalid')
        return
      }

      try {
        const session = await restoreSession()
        if (!cancelled) setUser(session.data.user)
      } catch {
        // Not signed in: the page offers sign-in.
      }

      if (!cancelled) setStage('ready')
    })()

    return () => {
      cancelled = true
    }
  }, [token])

  const handleAccept = async () => {
    setError('')
    setStage('accepting')
    try {
      const result = await acceptInvitation(token)
      if (user) rememberWorkspace(user.id, result.workspace.id)
      setMessage(result.message)
      setStage('accepted')
    } catch (err) {
      setError(getErrorMessage(err, 'Could not accept the invitation.'))
      setStage('ready')
    }
  }

  const handleSignOut = async () => {
    try {
      await logoutUser()
    } catch {
      // Signed out locally either way.
    }
    setUser(null)
  }

  // Full sign-in / register screen, then back to this invitation.
  if (stage === 'signing-in') {
    return (
      <AuthPage
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser)
          setStage('ready')
        }}
      />
    )
  }

  const emailMatches =
    !!user && !!preview && user.email.toLowerCase() === preview.email.toLowerCase()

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

        {stage === 'loading' && (
          <div role="status" className="flex items-center gap-3 text-sm text-gray-400">
            <Loader2 size={20} className="animate-spin text-violet-400" />
            Checking your invitation...
          </div>
        )}

        {stage === 'invalid' && (
          <div className="space-y-6">
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm leading-6 text-red-400"
            >
              <AlertCircle size={18} className="mt-1 shrink-0" />
              <span>{message}</span>
            </div>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="w-full rounded-xl bg-violet-600 py-4 text-sm font-semibold transition hover:bg-violet-500"
            >
              Go to NEXUS AI
            </button>
          </div>
        )}

        {stage === 'accepted' && (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={28} className="text-emerald-400" />
              <h1 className="text-2xl font-bold">You're in</h1>
            </div>
            <p role="status" className="text-sm leading-6 text-gray-400">
              {message}
            </p>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-4 text-sm font-semibold transition hover:brightness-110"
            >
              Open workspace
            </button>
          </div>
        )}

        {(stage === 'ready' || stage === 'accepting') && preview && (
          <div className="space-y-6">
            <div>
              <div className="mb-3 flex items-center gap-2 text-violet-400">
                <UserPlus size={18} />
                <p className="text-sm font-medium tracking-widest">INVITATION</p>
              </div>
              <h1 className="text-2xl font-bold">
                Join {preview.workspace_name ?? 'a workspace'}
              </h1>
              <p className="mt-3 text-sm leading-6 text-gray-400">
                {preview.inviter_name ?? 'A workspace admin'} invited{' '}
                <span className="text-gray-200">{preview.email}</span> to join as{' '}
                {ROLE_TEXT[preview.role] ?? preview.role}.
              </p>
            </div>

            {!user && (
              <>
                <p className="text-sm text-gray-500">
                  Sign in, or create an account, with{' '}
                  <span className="text-gray-300">{preview.email}</span> to accept.
                </p>
                <button
                  type="button"
                  onClick={() => setStage('signing-in')}
                  className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-4 text-sm font-semibold transition hover:brightness-110"
                >
                  Sign in or create account
                </button>
              </>
            )}

            {user && !emailMatches && (
              <>
                <div
                  role="alert"
                  className="rounded-xl border border-amber-400/20 bg-amber-500/10 p-4 text-sm leading-6 text-amber-200"
                >
                  You are signed in as <strong>{user.email}</strong>, but this
                  invitation is for <strong>{preview.email}</strong>. Sign out and
                  sign in with the invited address to accept.
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 py-4 text-sm transition hover:bg-white/10"
                >
                  <LogOut size={16} />
                  Sign out
                </button>
              </>
            )}

            {user && emailMatches && (
              <button
                type="button"
                onClick={() => void handleAccept()}
                disabled={stage === 'accepting'}
                className="flex w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-4 text-sm font-semibold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {stage === 'accepting' && <Loader2 size={18} className="animate-spin" />}
                {stage === 'accepting' ? 'Joining...' : 'Accept invitation'}
              </button>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400"
              >
                {error}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  )
}