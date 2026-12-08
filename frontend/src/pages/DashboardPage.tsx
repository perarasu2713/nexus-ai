import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  FileText,
  Files,
  HardDrive,
  Layers,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  UserPlus,
  Users,
} from 'lucide-react'

import StatusBadge from '../components/ui/StatusBadge'
import { getWorkspaceStats, type WorkspaceStats } from '../services/statsService'
import type { WorkspaceRole } from '../services/workspaceService'
import { getErrorMessage } from '../utils/apiError'
import { formatBytes, greeting, timeAgo } from '../utils/format'
import type { Page } from '../components/layout/Sidebar'

interface DashboardPageProps {
  workspaceId: string
  workspaceName: string
  userName: string
  role: WorkspaceRole | null
  onNavigate: (page: Page) => void
  onInvite: () => void
}

export default function DashboardPage({
  workspaceId,
  workspaceName,
  userName,
  role,
  onNavigate,
  onInvite,
}: DashboardPageProps) {
  const [stats, setStats] = useState<WorkspaceStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setStats(await getWorkspaceStats(workspaceId))
      setError('')
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load workspace stats.'))
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => {
    void load()
  }, [load])

  const canUpload = role !== null && role !== 'viewer'
  const isAdmin = role === 'owner' || role === 'admin'
  const firstName = userName.split(' ')[0] || userName
  const docs = stats?.documents

  const cards = [
    {
      label: 'Documents',
      value: docs?.total ?? 0,
      hint: docs ? `${docs.completed} ready${docs.processing ? ` · ${docs.processing} processing` : ''}` : '',
      icon: Files,
      accent: 'from-violet-500/25 to-violet-500/0 text-violet-300',
    },
    {
      label: 'Knowledge chunks',
      value: docs?.chunks ?? 0,
      hint: 'Searchable passages',
      icon: Layers,
      accent: 'from-blue-500/25 to-blue-500/0 text-blue-300',
    },
    {
      label: 'Your conversations',
      value: stats?.conversations ?? 0,
      hint: `${stats?.questions_asked ?? 0} questions asked`,
      icon: MessageSquare,
      accent: 'from-cyan-500/25 to-cyan-500/0 text-cyan-300',
    },
    {
      label: 'Storage used',
      value: formatBytes(docs?.storage_bytes ?? 0),
      hint: `${stats?.members ?? 0} ${stats?.members === 1 ? 'member' : 'members'}`,
      icon: HardDrive,
      accent: 'from-emerald-500/25 to-emerald-500/0 text-emerald-300',
    },
  ]

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:py-10">
      {/* Hero */}
      <section className="animate-fade-up relative overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-br from-violet-600/15 via-blue-600/5 to-transparent p-7 sm:p-9">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-violet-600/20 blur-[90px]" />
        <div className="pointer-events-none absolute -bottom-28 right-40 h-60 w-60 rounded-full bg-cyan-500/10 blur-[90px]" />

        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-400/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.18em] text-violet-200">
              <Sparkles size={12} />
              {workspaceName || 'Workspace'}
            </p>
            <h1 className="mt-4 text-3xl font-bold leading-tight text-white sm:text-4xl">
              {greeting()}, <span className="text-gradient">{firstName}</span>
            </h1>
            <p className="mt-3 text-sm leading-6 text-gray-400 sm:text-base">
              Ask questions about your documents and get answers that cite the exact page.
              Everything runs on a private, local AI model.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="group flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-900/40 transition hover:brightness-110"
            >
              <MessageSquare size={17} />
              Ask NEXUS AI
              <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />
            </button>
            {canUpload && (
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="glass flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-medium text-gray-200 transition hover:bg-white/[0.07]"
              >
                <UploadCloud size={17} />
                Upload documents
              </button>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="mt-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Stat cards */}
      <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ label, value, hint, icon: Icon, accent }, i) => (
          <div
            key={label}
            style={{ animationDelay: `${i * 60}ms` }}
            className="animate-fade-up glass group relative overflow-hidden rounded-2xl p-5 transition hover:border-white/15"
          >
            <div className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br ${accent} blur-2xl`} />
            <div className="relative flex items-center justify-between">
              <p className="text-sm text-gray-400">{label}</p>
              <Icon size={18} className={accent.split(' ').pop()} />
            </div>
            <p className="relative mt-4 text-3xl font-bold tracking-tight text-white">
              {loading && !stats ? <span className="inline-block h-8 w-16 animate-pulse rounded-lg bg-white/5" /> : value}
            </p>
            <p className="relative mt-1 text-xs text-gray-500">{hint}</p>
          </div>
        ))}
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-5">
        {/* Recent documents */}
        <div className="glass rounded-2xl p-6 lg:col-span-3">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-white">Recent documents</h2>
              <p className="text-xs text-gray-500">Latest additions to this knowledge base</p>
            </div>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Refresh"
              className="rounded-lg p-2 text-gray-500 transition hover:bg-white/10 hover:text-white"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>

          {loading && !stats ? (
            <div className="flex items-center gap-2 py-8 text-sm text-gray-500">
              <Loader2 size={16} className="animate-spin" /> Loading…
            </div>
          ) : stats && stats.recent_documents.length > 0 ? (
            <ul className="space-y-2">
              {stats.recent_documents.map((doc) => (
                <li
                  key={doc.document_id}
                  className="flex items-center gap-3 rounded-xl border border-white/[0.04] bg-white/[0.02] px-4 py-3"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-300">
                    <FileText size={17} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-white">{doc.filename}</p>
                    <p className="font-mono text-[11px] uppercase text-gray-500">
                      {doc.file_type} · {timeAgo(doc.created_at)}
                    </p>
                  </div>
                  <StatusBadge status={doc.status} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-white/10 px-6 py-10 text-center">
              <UploadCloud size={28} className="mx-auto text-gray-600" />
              <p className="mt-3 text-sm text-gray-400">No documents yet</p>
              <p className="mt-1 text-xs text-gray-600">
                {canUpload ? 'Upload a PDF or DOCX to get started.' : 'Ask an editor to add documents.'}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="mt-4 flex items-center gap-1.5 text-sm text-violet-300 transition hover:text-violet-200"
          >
            View all documents <ArrowRight size={14} />
          </button>
        </div>

        {/* Side column */}
        <div className="space-y-4 lg:col-span-2">
          <div className="glass rounded-2xl p-6">
            <h2 className="font-semibold text-white">Knowledge health</h2>
            <p className="text-xs text-gray-500">Document processing status</p>

            {(() => {
              const total = docs?.total || 0
              const parts = [
                { label: 'Ready', value: docs?.completed ?? 0, color: 'bg-emerald-400' },
                { label: 'Processing', value: docs?.processing ?? 0, color: 'bg-amber-400' },
                { label: 'Failed', value: docs?.failed ?? 0, color: 'bg-red-400' },
              ]
              return (
                <>
                  <div className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-white/[0.05]">
                    {total > 0 &&
                      parts.map((p) =>
                        p.value > 0 ? (
                          <div key={p.label} className={p.color} style={{ width: `${(p.value / total) * 100}%` }} />
                        ) : null
                      )}
                  </div>
                  <ul className="mt-4 space-y-2">
                    {parts.map((p) => (
                      <li key={p.label} className="flex items-center gap-2 text-sm">
                        <span className={`h-2 w-2 rounded-full ${p.color}`} />
                        <span className="text-gray-400">{p.label}</span>
                        <span className="ml-auto font-mono text-gray-300">{p.value}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )
            })()}
          </div>

          <div className="glass rounded-2xl p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300">
                <ShieldCheck size={19} />
              </div>
              <div>
                <h2 className="font-semibold text-white">Private by design</h2>
                <p className="text-xs text-gray-500">Local model · workspace-isolated search</p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-6 text-gray-400">
              Answers come only from this workspace's documents, and your questions never leave
              your own server.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={onInvite}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-200 transition hover:bg-white/[0.06]"
              >
                <UserPlus size={16} />
                Invite teammates
              </button>
            )}
            {!isAdmin && (
              <p className="mt-4 flex items-center gap-2 text-xs text-gray-500">
                <Users size={14} /> {stats?.members ?? 0} members in this workspace
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
