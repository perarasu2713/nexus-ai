import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Loader2,
  LogOut,
  Monitor,
  MonitorSmartphone,
  Smartphone,
  X,
} from 'lucide-react'

import {
  listSessions,
  revokeOtherSessions,
  revokeSession,
  type AccountSession,
} from '../../services/accountSessionsService'
import { getErrorMessage } from '../../utils/apiError'

interface SessionsDialogProps {
  open: boolean
  onClose: () => void
}

/** Turn a user-agent string into "Chrome on Windows". */
function describeDevice(userAgent: string | null): {
  label: string
  mobile: boolean
} {
  if (!userAgent) return { label: 'Unknown device', mobile: false }

  const ua = userAgent

  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /python|curl|httpx|requests/i.test(ua)
              ? 'Script / API client'
              : 'Browser'

  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : ''

  const mobile = /Android|iPhone|iPad|Mobile/.test(ua)

  return { label: os ? `${browser} on ${os}` : browser, mobile }
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function SessionsDialog({ open, onClose }: SessionsDialogProps) {
  const [sessions, setSessions] = useState<AccountSession[]>([])
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      setSessions(await listSessions())
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load your sessions.'))
    } finally {
      setLoading(false)
    }
  }, [])

  // Load fresh data every time the dialog opens.
  useEffect(() => {
    if (!open) return
    setMessage('')
    void load()
  }, [open, load])

  // Close with the Escape key.
  useEffect(() => {
    if (!open) return

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  const handleRevoke = async (sessionId: string) => {
    setBusyId(sessionId)
    setMessage('')
    setError('')

    try {
      const response = await revokeSession(sessionId)
      setMessage(response.message)
      await load()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not sign out that device.'))
    } finally {
      setBusyId(null)
    }
  }

  const handleRevokeOthers = async () => {
    setBusyId('others')
    setMessage('')
    setError('')

    try {
      const response = await revokeOtherSessions()
      setMessage(response.message)
      await load()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not sign out other devices.'))
    } finally {
      setBusyId(null)
    }
  }

  const otherCount = sessions.filter((session) => !session.is_current).length

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sessions-dialog-title"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/10 bg-[#101019] p-7 shadow-2xl shadow-violet-950/30 sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-violet-400">
              <MonitorSmartphone size={18} />
              <p className="text-sm font-medium tracking-widest">SECURITY</p>
            </div>
            <h2 id="sessions-dialog-title" className="text-2xl font-bold">
              Where you're signed in
            </h2>
            <p className="mt-2 text-sm text-gray-500">
              If you don't recognise a device, sign it out and change your
              password.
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

        {loading && sessions.length === 0 ? (
          <div className="flex items-center gap-3 py-8 text-sm text-gray-400">
            <Loader2 size={18} className="animate-spin text-violet-400" />
            Loading your sessions...
          </div>
        ) : (
          <ul className="space-y-3">
            {sessions.map((session) => {
              const device = describeDevice(session.user_agent)
              const DeviceIcon = device.mobile ? Smartphone : Monitor

              return (
                <li
                  key={session.id}
                  className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 ${
                    session.is_current
                      ? 'border-violet-500/30 bg-violet-500/[0.06]'
                      : 'border-white/10 bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <DeviceIcon size={22} className="mt-0.5 shrink-0 text-gray-400" />
                    <div>
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {device.label}
                        {session.is_current && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-400">
                            This device
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-gray-500">
                        IP {session.ip_address ?? 'unknown'} · Signed in{' '}
                        {formatDateTime(session.signed_in_at)}
                        <br />
                        Last active {formatDateTime(session.last_active_at)}
                      </p>
                    </div>
                  </div>

                  {!session.is_current && (
                    <button
                      type="button"
                      onClick={() => void handleRevoke(session.id)}
                      disabled={busyId !== null}
                      className="flex items-center gap-2 rounded-lg border border-red-500/30 px-3 py-2 text-sm text-red-300 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {busyId === session.id ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <LogOut size={15} />
                      )}
                      Sign out
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {message && (
          <p role="status" className="mt-5 flex items-center gap-2 text-sm text-emerald-400">
            <CheckCircle2 size={16} />
            {message}
          </p>
        )}

        {error && (
          <p role="alert" className="mt-5 text-sm text-red-400">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          {otherCount > 0 && (
            <button
              type="button"
              onClick={() => void handleRevokeOthers()}
              disabled={busyId !== null}
              className="flex items-center gap-2 rounded-xl bg-red-500/90 px-4 py-3 text-sm font-semibold transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyId === 'others' && <Loader2 size={15} className="animate-spin" />}
              Sign out all other devices ({otherCount})
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 px-5 py-3 text-sm transition hover:bg-white/10"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}