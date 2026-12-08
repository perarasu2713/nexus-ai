import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  Building2,
  ChevronLeft,
  ChevronRight,
  FileText,
  KeyRound,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react'

import { getMyActivity, type AuditEvent, type AuditPage } from '../services/auditService'
import { getErrorMessage } from '../utils/apiError'
import { humanizeAction, timeAgo } from '../utils/format'

const PAGE_SIZE = 20

function iconFor(action: string) {
  if (action.startsWith('document')) return { Icon: FileText, tone: 'text-violet-300 bg-violet-500/10' }
  if (action.startsWith('chat') || action.startsWith('conversation'))
    return { Icon: MessageSquare, tone: 'text-cyan-300 bg-cyan-500/10' }
  if (action.startsWith('auth') || action.includes('password') || action.includes('session'))
    return { Icon: KeyRound, tone: 'text-amber-300 bg-amber-500/10' }
  if (action.includes('email')) return { Icon: Mail, tone: 'text-blue-300 bg-blue-500/10' }
  if (action.includes('member') || action.includes('invitation'))
    return { Icon: Users, tone: 'text-emerald-300 bg-emerald-500/10' }
  if (action.startsWith('workspace') || action.startsWith('organization'))
    return { Icon: Building2, tone: 'text-pink-300 bg-pink-500/10' }
  return { Icon: Activity, tone: 'text-gray-300 bg-white/5' }
}

/** One safe, short detail to show: never question or document text. */
function detailLine(event: AuditEvent): string {
  const d = event.details ?? {}
  const parts: string[] = []
  if (typeof d.filename === 'string') parts.push(d.filename)
  if (typeof d.name === 'string') parts.push(d.name)
  if (typeof d.total_chunks === 'number') parts.push(`${d.total_chunks} chunks`)
  if (typeof d.retrieved_chunks === 'number') parts.push(`${d.retrieved_chunks} sources used`)
  if (typeof d.role === 'string') parts.push(`role: ${d.role}`)
  if (typeof d.error_type === 'string') parts.push(`error: ${d.error_type}`)
  return parts.join(' · ')
}

export default function ActivityPage() {
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<AuditPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (target: number) => {
    setLoading(true)
    try {
      setResult(await getMyActivity(target, PAGE_SIZE))
      setError('')
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load activity.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(page)
  }, [load, page])

  const totalPages = result?.pagination.total_pages ?? 0

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-8 lg:py-10">
      <header className="animate-fade-up flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-violet-300">Security log</p>
          <h1 className="mt-2 text-3xl font-bold text-white">Activity</h1>
          <p className="mt-2 flex items-center gap-2 text-sm text-gray-500">
            <ShieldCheck size={15} className="text-emerald-400" />
            Your account's recorded actions. Questions and document text are never logged.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(page)}
          className="glass flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm text-gray-300 transition hover:bg-white/[0.07]"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </header>

      {error && (
        <div role="alert" className="mt-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="glass mt-6 overflow-hidden rounded-2xl">
        {loading && !result ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-gray-500">
            <Loader2 size={18} className="animate-spin" /> Loading activity…
          </div>
        ) : result && result.data.length > 0 ? (
          <ul className="divide-y divide-white/[0.05]">
            {result.data.map((event) => {
              const { Icon, tone } = iconFor(event.action)
              const detail = detailLine(event)
              return (
                <li key={event.id} className="flex items-center gap-4 px-5 py-4 transition hover:bg-white/[0.02]">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone}`}>
                    <Icon size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white">{humanizeAction(event.action)}</p>
                    {detail && <p className="truncate text-xs text-gray-500">{detail}</p>}
                  </div>
                  <time
                    dateTime={event.created_at}
                    title={new Date(event.created_at).toLocaleString()}
                    className="shrink-0 font-mono text-[11px] text-gray-500"
                  >
                    {timeAgo(event.created_at)}
                  </time>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="py-20 text-center text-sm text-gray-500">No activity recorded yet.</p>
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-5 flex items-center justify-between text-sm text-gray-400">
          <span className="font-mono text-xs">
            Page {page} of {totalPages} · {result?.pagination.total} events
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => p - 1)}
              className="glass flex items-center gap-1 rounded-lg px-3 py-2 transition hover:bg-white/[0.07] disabled:opacity-30"
            >
              <ChevronLeft size={15} /> Newer
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="glass flex items-center gap-1 rounded-lg px-3 py-2 transition hover:bg-white/[0.07] disabled:opacity-30"
            >
              Older <ChevronRight size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
