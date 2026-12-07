import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, Loader2, Mail, UserPlus, X } from 'lucide-react'

import {
  inviteMember,
  listInvitations,
  revokeInvitation,
  type InvitableRole,
  type PendingInvitation,
} from '../../services/invitationService'
import type { WorkspaceRole } from '../../services/workspaceService'
import { getErrorMessage } from '../../utils/apiError'

interface InviteDialogProps {
  open: boolean
  onClose: () => void
  workspaceId: string
  workspaceName: string
  myRole: WorkspaceRole
}

const ROLE_OPTIONS: { value: InvitableRole; label: string; hint: string }[] = [
  { value: 'viewer', label: 'Viewer', hint: 'Read documents and ask questions' },
  { value: 'editor', label: 'Editor', hint: 'Also upload and manage documents' },
  { value: 'admin', label: 'Admin', hint: 'Also invite and manage members' },
]

const inputClass =
  'w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20'

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export default function InviteDialog({
  open,
  onClose,
  workspaceId,
  workspaceName,
  myRole,
}: InviteDialogProps) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InvitableRole>('editor')
  const [sending, setSending] = useState(false)
  const [pending, setPending] = useState<PendingInvitation[]>([])
  const [loadingPending, setLoadingPending] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  // Only the owner may invite admins (the backend enforces this too).
  const roleOptions = ROLE_OPTIONS.filter(
    (option) => option.value !== 'admin' || myRole === 'owner'
  )

  const loadPending = useCallback(async () => {
    setLoadingPending(true)
    try {
      setPending(await listInvitations(workspaceId))
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load pending invitations.'))
    } finally {
      setLoadingPending(false)
    }
  }, [workspaceId])

  useEffect(() => {
    if (!open) return
    setEmail('')
    setRole('editor')
    setMessage('')
    setError('')
    void loadPending()
  }, [open, loadPending])

  useEffect(() => {
    if (!open) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMessage('')
    setError('')

    const trimmed = email.trim()
    if (!trimmed) {
      setError('Enter an email address.')
      return
    }

    setSending(true)
    try {
      const response = await inviteMember(workspaceId, trimmed, role)
      setMessage(response.message)
      setEmail('')
      await loadPending()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not send the invitation.'))
    } finally {
      setSending(false)
    }
  }

  const handleRevoke = async (invitationId: string) => {
    setBusyId(invitationId)
    setMessage('')
    setError('')
    try {
      const response = await revokeInvitation(workspaceId, invitationId)
      setMessage(response.message)
      await loadPending()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not cancel the invitation.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-dialog-title"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/10 bg-[#101019] p-7 shadow-2xl shadow-violet-950/30 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-violet-400">
              <UserPlus size={18} />
              <p className="text-sm font-medium tracking-widest">INVITE</p>
            </div>
            <h2 id="invite-dialog-title" className="text-2xl font-bold">
              Invite people to {workspaceName}
            </h2>
            <p className="mt-2 text-sm text-gray-500">
              They will get an email link, valid for 7 days, and must accept it
              while signed in with that email address.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-gray-400 transition hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleInvite} className="space-y-4">
          <div>
            <label htmlFor="invite-email" className="mb-2 block text-sm text-gray-300">
              Email address
            </label>
            <input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colleague@company.com"
              autoComplete="off"
              autoFocus
              required
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="invite-role" className="mb-2 block text-sm text-gray-300">
              Role
            </label>
            <select
              id="invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as InvitableRole)}
              className={`${inputClass} [&>option]:bg-[#101019]`}
            >
              {roleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} — {option.hint}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={sending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-3 text-sm font-semibold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
            {sending ? 'Sending...' : 'Send invitation'}
          </button>
        </form>

        {message && (
          <p role="status" className="mt-4 flex items-center gap-2 text-sm text-emerald-400">
            <CheckCircle2 size={16} />
            {message}
          </p>
        )}

        {error && (
          <p role="alert" className="mt-4 text-sm text-red-400">
            {error}
          </p>
        )}

        <div className="mt-8">
          <p className="mb-3 text-xs font-medium tracking-widest text-gray-500">
            PENDING INVITATIONS
          </p>

          {loadingPending && pending.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-gray-500">
              <Loader2 size={15} className="animate-spin" /> Loading...
            </p>
          ) : pending.length === 0 ? (
            <p className="text-sm text-gray-500">No pending invitations.</p>
          ) : (
            <ul className="space-y-2">
              {pending.map((invitation) => (
                <li
                  key={invitation.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-medium">{invitation.email}</p>
                    <p className="text-xs text-gray-500">
                      {invitation.role.charAt(0).toUpperCase() + invitation.role.slice(1)} ·
                      expires {formatDate(invitation.expires_at)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRevoke(invitation.id)}
                    disabled={busyId !== null}
                    className="flex items-center gap-2 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-300 transition hover:bg-red-500/10 disabled:opacity-60"
                  >
                    {busyId === invitation.id && <Loader2 size={13} className="animate-spin" />}
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}