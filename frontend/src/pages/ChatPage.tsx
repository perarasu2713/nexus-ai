import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlertCircle,
  ArrowUp,
  BrainCircuit,
  Check,
  Copy,
  FileText,
  History,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  ScanSearch,
  Search,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react'

import MarkdownContent from '../components/ui/MarkdownContent'
import RagXRay from '../components/chat/RagXRay'
import Modal from '../components/ui/Modal'
import SourceLens, { type LensTarget } from '../components/viewer/SourceLens'
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  streamMessage,
  type Citation,
  type ConversationMessage,
  type ConversationSummary,
  type RagTrace,
  type StreamRequest,
  type TraceStage,
} from '../services/conversationService'
import { getErrorMessage } from '../utils/apiError'
import { timeAgo } from '../utils/format'

export interface DocumentFilter {
  id: string
  filename: string
}

interface ChatPageProps {
  workspaceId: string
  documentFilter: DocumentFilter | null
  onClearDocumentFilter: () => void
}

type ViewMessage = ConversationMessage & {
  pending?: boolean
  error?: string
  stopped?: boolean
}

const TEMP_USER = 'temp-user'
const TEMP_ASSISTANT = 'temp-assistant'
const MAX_QUESTION = 2000
const DEEP_KEY = 'nexus_deep_rag'

function readDeepPreference(): boolean {
  try {
    return window.localStorage.getItem(DEEP_KEY) === '1'
  } catch {
    return false
  }
}

function applyStage(trace: RagTrace | null | undefined, stage: TraceStage, mode: RagTrace['mode']): RagTrace {
  const base: RagTrace = trace ?? { mode, stages: [] }
  const exists = base.stages.some((s) => s.key === stage.key)
  return {
    ...base,
    stages: exists ? base.stages.map((s) => (s.key === stage.key ? stage : s)) : [...base.stages, stage],
  }
}

const SUGGESTIONS = [
  { title: 'Summarize', prompt: 'Give me a short summary of the key points in my documents.' },
  { title: 'Find facts', prompt: 'What important dates, names and numbers are mentioned?' },
  { title: 'Compare', prompt: 'Compare the main topics covered across my documents in a table.' },
  { title: 'Explain', prompt: 'Explain the most important section in simple terms.' },
]

export default function ChatPage({ workspaceId, documentFilter, onClearDocumentFilter }: ChatPageProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ViewMessage[]>([])
  const [threadLoading, setThreadLoading] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState('')
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ConversationSummary | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [lensTarget, setLensTarget] = useState<LensTarget | null>(null)
  const [deep, setDeep] = useState(readDeepPreference)

  const toggleDeep = () =>
    setDeep((value) => {
      try {
        window.localStorage.setItem(DEEP_KEY, value ? '0' : '1')
      } catch {
        // Remembering the choice is optional.
      }
      return !value
    })

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // ---------- data ----------

  useEffect(() => {
    let cancelled = false
    listConversations(workspaceId)
      .then((list) => !cancelled && setConversations(list))
      .catch((err) => !cancelled && setError(getErrorMessage(err, 'Could not load conversations.')))
      .finally(() => !cancelled && setListLoading(false))
    return () => {
      cancelled = true
      abortRef.current?.abort()
    }
  }, [workspaceId])

  const upsertConversation = (conversation: ConversationSummary) =>
    setConversations((list) => [conversation, ...list.filter((c) => c.id !== conversation.id)])

  const openConversation = async (id: string) => {
    if (streaming || id === activeId) return
    setHistoryOpen(false)
    setActiveId(id)
    setMessages([])
    setError('')
    setThreadLoading(true)
    stickToBottom.current = true
    try {
      const detail = await getConversation(id)
      setMessages(detail.messages)
    } catch (err) {
      setError(getErrorMessage(err, 'Could not open this conversation.'))
    } finally {
      setThreadLoading(false)
    }
  }

  const newChat = () => {
    if (streaming) return
    setActiveId(null)
    setMessages([])
    setError('')
    setHistoryOpen(false)
    textareaRef.current?.focus()
  }

  // ---------- streaming ----------

  const updatePending = (patch: (m: ViewMessage) => Partial<ViewMessage>) =>
    setMessages((list) => list.map((m) => (m.id === TEMP_ASSISTANT ? { ...m, ...patch(m) } : m)))

  const runStream = useCallback(
    async (conversationId: string, body: StreamRequest, base: ViewMessage[], question: string) => {
      const now = new Date().toISOString()
      stickToBottom.current = true
      setError('')
      setStreaming(true)
      setMessages([
        ...base,
        { id: TEMP_USER, role: 'user', content: question, citations: [], created_at: now },
        {
          id: TEMP_ASSISTANT,
          role: 'assistant',
          content: '',
          citations: [],
          created_at: now,
          pending: true,
          trace: { mode: body.deep ? 'deep' : 'standard', stages: [] },
        },
      ])

      const controller = new AbortController()
      abortRef.current = controller

      try {
        await streamMessage(
          conversationId,
          body,
          {
            onSources: (sources: Citation[]) => updatePending(() => ({ citations: sources })),
            onToken: (token) => updatePending((m) => ({ content: m.content + token })),
            onDone: (result) => {
              setMessages((list) => [
                ...list.filter((m) => m.id !== TEMP_USER && m.id !== TEMP_ASSISTANT),
                result.user_message,
                result.assistant_message,
              ])
              upsertConversation(result.conversation)
            },
            onError: (detail) => updatePending(() => ({ pending: false, error: detail })),
            onStage: (stage) =>
              updatePending((m) => ({ trace: applyStage(m.trace, stage, body.deep ? 'deep' : 'standard') })),
          },
          controller.signal
        )
      } catch (err) {
        if (controller.signal.aborted) {
          updatePending(() => ({ pending: false, stopped: true }))
        } else {
          updatePending(() => ({
            pending: false,
            error: err instanceof Error ? err.message : 'Something went wrong.',
          }))
        }
      } finally {
        abortRef.current = null
        setStreaming(false)
      }
    },
    []
  )

  const send = async (text: string) => {
    const question = text.trim().slice(0, MAX_QUESTION)
    if (!question || streaming) return

    setInput('')
    let conversationId = activeId

    if (!conversationId) {
      try {
        const created = await createConversation(workspaceId)
        conversationId = created.id
        setActiveId(created.id)
        upsertConversation(created)
      } catch (err) {
        setError(getErrorMessage(err, 'Could not start a conversation.'))
        setInput(question)
        return
      }
    }

    const base = messages.filter((m) => m.id !== TEMP_USER && m.id !== TEMP_ASSISTANT)
    await runStream(
      conversationId,
      { question, document_id: documentFilter?.id, top_k: 4, deep },
      base,
      question
    )
  }

  const regenerate = async () => {
    if (!activeId || streaming || messages.length < 2) return
    const last = messages[messages.length - 1]
    const previous = messages[messages.length - 2]
    if (last.role !== 'assistant' || previous.role !== 'user') return

    await runStream(
      activeId,
      { regenerate: true, document_id: documentFilter?.id, top_k: 4, deep },
      messages.slice(0, -2),
      previous.content
    )
  }

  // ---------- conversation actions ----------

  const saveRename = async (conversation: ConversationSummary) => {
    const title = editTitle.trim()
    setEditingId(null)
    if (!title || title === conversation.title) return
    try {
      const updated = await renameConversation(conversation.id, title)
      setConversations((list) => list.map((c) => (c.id === updated.id ? updated : c)))
    } catch (err) {
      setError(getErrorMessage(err, 'Could not rename the conversation.'))
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await deleteConversation(target.id)
      setConversations((list) => list.filter((c) => c.id !== target.id))
      if (target.id === activeId) newChat()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not delete the conversation.'))
    }
  }

  // ---------- scrolling & input ----------

  useEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [messages])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [input])

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send(input)
    }
  }

  const copyMessage = (message: ViewMessage) => {
    void navigator.clipboard.writeText(message.content)
    setCopiedId(message.id)
    window.setTimeout(() => setCopiedId((id) => (id === message.id ? null : id)), 1500)
  }

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations
  }, [conversations, search])

  const activeConversation = conversations.find((c) => c.id === activeId)
  const lastMessage = messages[messages.length - 1]

  const openSource = (citation: Citation) =>
    setLensTarget({
      documentId: citation.document_id,
      filename: citation.filename,
      chunkId: citation.chunk_id,
      pageNumber: citation.page_number,
      index: citation.index,
      similarity: citation.similarity_score,
    })

  // ---------- render ----------

  const historyPanel = (
    <div className="flex h-full flex-col">
      <div className="space-y-3 p-4">
        <button
          type="button"
          onClick={newChat}
          disabled={streaming}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-900/30 transition hover:brightness-110 disabled:opacity-50"
        >
          <Plus size={16} /> New chat
        </button>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats"
            className="w-full rounded-lg border border-white/[0.06] bg-white/[0.03] py-2 pl-9 pr-3 text-sm text-white outline-none placeholder:text-gray-600 focus:border-violet-500/40"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {listLoading ? (
          <div className="flex items-center gap-2 px-3 py-4 text-sm text-gray-500">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        ) : filteredConversations.length === 0 ? (
          <p className="px-3 py-4 text-sm text-gray-600">
            {conversations.length === 0 ? 'No conversations yet.' : 'No chats match.'}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {filteredConversations.map((c) => {
              const active = c.id === activeId
              return (
                <li key={c.id} className="group relative">
                  {editingId === c.id ? (
                    <input
                      autoFocus
                      value={editTitle}
                      maxLength={255}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onBlur={() => void saveRename(c)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void saveRename(c)
                        if (e.key === 'Escape') setEditingId(null)
                      }}
                      className="w-full rounded-lg border border-violet-500/50 bg-white/[0.05] px-3 py-2 text-sm text-white outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => void openConversation(c.id)}
                      className={`w-full rounded-lg px-3 py-2.5 pr-16 text-left transition ${
                        active ? 'bg-violet-500/15 text-white' : 'text-gray-400 hover:bg-white/[0.04] hover:text-gray-200'
                      }`}
                    >
                      <span className="block truncate text-sm">{c.title}</span>
                      <span className="block text-[11px] text-gray-600">{timeAgo(c.updated_at)}</span>
                    </button>
                  )}
                  {editingId !== c.id && (
                    <div className="absolute right-2 top-1/2 hidden -translate-y-1/2 gap-0.5 group-hover:flex">
                      <button
                        type="button"
                        aria-label="Rename"
                        onClick={() => {
                          setEditingId(c.id)
                          setEditTitle(c.title)
                        }}
                        className="rounded-md p-1.5 text-gray-500 hover:bg-white/10 hover:text-white"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete"
                        onClick={() => setDeleteTarget(c)}
                        className="rounded-md p-1.5 text-gray-500 hover:bg-red-500/15 hover:text-red-300"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex min-h-0 flex-1">
      {/* History (desktop) */}
      <aside className="hidden w-72 shrink-0 border-r border-white/[0.06] bg-black/10 md:block">{historyPanel}</aside>

      {/* History (mobile drawer) */}
      {historyOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setHistoryOpen(false)} />
          <div className="glass-strong absolute inset-y-0 left-0 w-80 max-w-[85%]">{historyPanel}</div>
        </div>
      )}

      {/* Thread */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-3.5">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-label="Chat history"
            className="rounded-lg p-2 text-gray-400 hover:bg-white/10 md:hidden"
          >
            <History size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold text-white">
              {activeConversation?.title ?? 'New chat'}
            </h1>
            <p className="font-mono text-[11px] text-gray-500">
              {documentFilter ? `Searching 1 document` : 'Searching all workspace documents'} · {deep ? 'Deep RAG' : 'Standard RAG'} · qwen2.5 local
            </p>
          </div>
          {activeId && (
            <button
              type="button"
              onClick={newChat}
              disabled={streaming}
              className="hidden items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-gray-300 transition hover:bg-white/[0.06] disabled:opacity-40 sm:flex"
            >
              <Plus size={14} /> New chat
            </button>
          )}
        </header>

        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="mx-auto w-full max-w-3xl px-5 py-8">
            {threadLoading ? (
              <div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-500">
                <Loader2 size={18} className="animate-spin" /> Loading conversation…
              </div>
            ) : messages.length === 0 ? (
              <div className="animate-fade-up flex flex-col items-center py-10 text-center sm:py-16">
                <div className="relative">
                  <div className="absolute inset-0 rounded-3xl bg-violet-600/40 blur-2xl" />
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-violet-600 to-blue-600 shadow-xl shadow-violet-900/50">
                    <BrainCircuit size={30} className="text-white" />
                  </div>
                </div>
                <h2 className="mt-7 text-2xl font-bold text-white sm:text-3xl">
                  How can I help with your <span className="text-gradient">documents</span>?
                </h2>
                <p className="mt-3 max-w-md text-sm leading-6 text-gray-500">
                  Ask anything. Answers come only from this workspace's documents and cite the exact source.
                </p>
                <div className="mt-9 grid w-full gap-3 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => void send(s.prompt)}
                      className="glass group rounded-2xl p-4 text-left transition hover:border-violet-400/30 hover:bg-violet-500/[0.06]"
                    >
                      <p className="text-sm font-medium text-white">{s.title}</p>
                      <p className="mt-1 text-xs leading-5 text-gray-500 group-hover:text-gray-400">{s.prompt}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-8">
                {messages.map((message) =>
                  message.role === 'user' ? (
                    <div key={message.id} className="animate-fade-up flex justify-end">
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-to-br from-violet-600 to-blue-700 px-4 py-3 text-sm leading-6 text-white shadow-lg shadow-violet-950/40">
                        {message.content}
                      </div>
                    </div>
                  ) : (
                    <div key={message.id} className="animate-fade-up flex gap-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600/30 to-blue-600/20 ring-1 ring-violet-400/20">
                        <BrainCircuit size={16} className="text-violet-200" />
                      </div>

                      <div className="min-w-0 flex-1">
                        {message.trace && <RagXRay trace={message.trace} live={!!message.pending} />}

                        {message.pending && !message.content && message.trace ? null : message.pending && !message.content ? (
                          <p className="shimmer-text py-1 text-sm font-medium">
                            {message.citations.length > 0
                              ? `Reading ${message.citations.length} relevant passages…`
                              : 'Searching your documents…'}
                          </p>
                        ) : (
                          <MarkdownContent
                            content={message.content}
                            citations={message.citations}
                            streaming={message.pending}
                            onCite={
                              message.pending
                                ? undefined
                                : (index) => {
                                    const citation = message.citations.find((c) => c.index === index)
                                    if (citation) openSource(citation)
                                  }
                            }
                          />
                        )}

                        {message.error && (
                          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2.5 text-sm text-red-300">
                            <AlertCircle size={16} className="mt-0.5 shrink-0" />
                            {message.error}
                          </div>
                        )}

                        {message.stopped && (
                          <p className="mt-2 text-xs text-amber-300/80">Stopped. This answer wasn't saved.</p>
                        )}

                        {message.citations.length > 0 && !message.pending && (
                          <details className="group/src mt-4">
                            <summary className="flex cursor-pointer list-none items-center gap-2 text-xs text-gray-500 transition hover:text-gray-300">
                              <FileText size={13} className="text-violet-300" />
                              {message.citations.length} sources ·{' '}
                              {[...new Set(message.citations.map((c) => c.filename))].join(', ')}
                              <span className="text-violet-300 group-open/src:hidden">Show · verify in Source Lens</span>
                              <span className="hidden text-violet-300 group-open/src:inline">Hide</span>
                            </summary>
                            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                              {message.citations.map((c) => (
                                <button
                                  key={c.chunk_id}
                                  type="button"
                                  onClick={() => openSource(c)}
                                  title="Open in Source Lens"
                                  className="glass group/card rounded-xl p-3 text-left transition hover:border-violet-400/40 hover:bg-violet-500/[0.06] hover:shadow-[0_0_24px_-6px_rgb(139_92_246/0.6)]"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="flex h-5 min-w-5 items-center justify-center rounded-md bg-violet-500/20 px-1 font-mono text-[10px] text-violet-200">
                                      {c.index}
                                    </span>
                                    <span className="truncate text-xs font-medium text-gray-200">{c.filename}</span>
                                    <span className="ml-auto shrink-0 font-mono text-[10px] text-gray-500">
                                      {c.page_number != null ? `p.${c.page_number}` : ''}
                                    </span>
                                  </div>
                                  <p className="mt-2 line-clamp-3 text-xs leading-5 text-gray-500">{c.snippet}</p>
                                  <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-violet-300 opacity-70 transition group-hover/card:opacity-100">
                                    <ScanSearch size={12} /> View in Source Lens
                                  </p>
                                </button>
                              ))}
                            </div>
                          </details>
                        )}

                        {!message.pending && message.content && (
                          <div className="mt-3 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => copyMessage(message)}
                              className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-gray-500 transition hover:bg-white/[0.06] hover:text-gray-200"
                            >
                              {copiedId === message.id ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                              {copiedId === message.id ? 'Copied' : 'Copy'}
                            </button>
                            {message === lastMessage && !streaming && !message.stopped && !message.error && (
                              <button
                                type="button"
                                onClick={() => void regenerate()}
                                className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-gray-500 transition hover:bg-white/[0.06] hover:text-gray-200"
                              >
                                <RefreshCw size={13} /> Regenerate
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            {error && (
              <div role="alert" className="mt-6 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-white/[0.06] bg-black/10 px-5 pb-5 pt-4">
          <div className="mx-auto w-full max-w-3xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleDeep}
                disabled={streaming}
                aria-pressed={deep}
                title="Deep RAG: query expansion, rank fusion and cross-encoder re-ranking. Slower, but finds better passages."
                className={`group flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-medium transition disabled:opacity-50 ${
                  deep
                    ? 'border-fuchsia-400/40 bg-gradient-to-r from-fuchsia-500/20 to-violet-500/20 text-fuchsia-100 shadow-[0_0_18px_-4px_rgb(217_70_239/0.6)]'
                    : 'border-white/10 bg-white/[0.03] text-gray-400 hover:text-gray-200'
                }`}
              >
                <span
                  className={`relative flex h-5 w-9 items-center rounded-full transition ${deep ? 'bg-gradient-to-r from-fuchsia-500 to-violet-500' : 'bg-white/10'}`}
                >
                  <span
                    className={`absolute flex h-4 w-4 items-center justify-center rounded-full bg-white shadow transition-all ${deep ? 'left-[18px]' : 'left-0.5'}`}
                  >
                    <Zap size={9} className={deep ? 'text-fuchsia-600' : 'text-gray-400'} />
                  </span>
                </span>
                Deep RAG
                <span className="hidden text-[10px] font-normal opacity-70 sm:inline">
                  {deep ? 'multi-query + re-ranking' : 'off'}
                </span>
              </button>
            </div>

            {documentFilter && (
              <div className="mb-2 inline-flex max-w-full items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 py-1 pl-3 pr-1.5 text-xs text-violet-200">
                <FileText size={13} />
                <span className="truncate">Only searching {documentFilter.filename}</span>
                <button
                  type="button"
                  aria-label="Search all documents"
                  onClick={onClearDocumentFilter}
                  className="rounded-full p-0.5 hover:bg-white/10"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="glass flex items-end gap-2 rounded-2xl p-2 transition focus-within:border-violet-400/40 focus-within:shadow-[0_0_0_4px_rgb(139_92_246/0.08)]">
              <MessageSquare size={18} className="mb-2.5 ml-2 shrink-0 text-gray-600" />
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                maxLength={MAX_QUESTION}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about your documents…"
                className="max-h-[200px] min-h-[40px] flex-1 resize-none bg-transparent px-1 py-2.5 text-sm text-white outline-none placeholder:text-gray-600"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="Stop generating"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
                >
                  <Square size={14} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void send(input)}
                  disabled={!input.trim()}
                  aria-label="Send"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 text-white shadow-lg shadow-violet-900/40 transition hover:brightness-110 disabled:opacity-30 disabled:shadow-none"
                >
                  <ArrowUp size={18} />
                </button>
              )}
            </div>
            <p className="mt-2 text-center text-[11px] text-gray-600">
              Enter to send · Shift + Enter for a new line · AI can make mistakes, so check the cited sources
            </p>
          </div>
        </div>
      </section>

      <SourceLens target={lensTarget} onClose={() => setLensTarget(null)} />

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Delete conversation?"
        subtitle={deleteTarget?.title}
        icon={<Trash2 size={18} />}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-200 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-500"
            >
              Delete
            </button>
          </>
        }
      >
        <p className="text-sm leading-6 text-gray-400">All messages in this conversation will be permanently deleted.</p>
      </Modal>
    </div>
  )
}
