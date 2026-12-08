import { useCallback, useEffect, useMemo, useState } from 'react'
import { useDropzone, type FileRejection } from 'react-dropzone'
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  GraduationCap,
  Loader2,
  MessageSquare,
  RefreshCw,
  ScanSearch,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'

import Modal from '../components/ui/Modal'
import SourceLens, { type LensTarget } from '../components/viewer/SourceLens'
import MarkdownContent from '../components/ui/MarkdownContent'
import StatusBadge from '../components/ui/StatusBadge'
import {
  deleteDocument,
  downloadDocument,
  getDocuments,
  summarizeDocument,
  type DocumentItem,
  type DocumentSummary,
} from '../services/documentService'
import { uploadDocument } from '../services/uploadService'
import type { WorkspaceRole } from '../services/workspaceService'
import { getErrorMessage } from '../utils/apiError'
import { formatBytes, timeAgo } from '../utils/format'

interface DocumentsPageProps {
  workspaceId: string
  role: WorkspaceRole | null
  onAskDocument: (document: DocumentItem) => void
  onQuizDocument: (document: DocumentItem) => void
}

interface UploadItem {
  id: string
  name: string
  size: number
  progress: number
  state: 'uploading' | 'done' | 'error'
  error?: string
}

const MAX_SIZE = 10 * 1024 * 1024
const POLL_MS = 3000

export default function DocumentsPage({ workspaceId, role, onAskDocument, onQuizDocument }: DocumentsPageProps) {
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)

  const [summaryDoc, setSummaryDoc] = useState<DocumentItem | null>(null)
  const [summary, setSummary] = useState<DocumentSummary | null>(null)
  const [summaryError, setSummaryError] = useState('')
  const [copied, setCopied] = useState(false)

  const [deleteDoc, setDeleteDoc] = useState<DocumentItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [lensTarget, setLensTarget] = useState<LensTarget | null>(null)

  const canEdit = role === 'owner' || role === 'admin' || role === 'editor'

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true)
      try {
        const response = await getDocuments(workspaceId)
        setDocuments(response.data)
        setError('')
      } catch (err) {
        setError(getErrorMessage(err, 'Could not load documents.'))
      } finally {
        setLoading(false)
      }
    },
    [workspaceId]
  )

  useEffect(() => {
    void load()
  }, [load])

  // While anything is processing, refresh quietly until it finishes.
  const anyProcessing = documents.some((d) => d.status === 'processing' || d.status === 'uploaded')

  useEffect(() => {
    if (!anyProcessing) return
    const timer = window.setInterval(() => void load(true), POLL_MS)
    return () => window.clearInterval(timer)
  }, [anyProcessing, load])

  const updateUpload = (id: string, patch: Partial<UploadItem>) =>
    setUploads((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)))

  const uploadFiles = useCallback(
    async (files: File[]) => {
      for (const file of files) {
        const id = crypto.randomUUID()
        setUploads((items) => [
          { id, name: file.name, size: file.size, progress: 0, state: 'uploading' },
          ...items,
        ])

        try {
          await uploadDocument(file, workspaceId, (progress) => updateUpload(id, { progress }))
          updateUpload(id, { state: 'done', progress: 100 })
          void load(true)
        } catch (err) {
          updateUpload(id, { state: 'error', error: getErrorMessage(err, 'Upload failed.') })
        }
      }
    },
    [workspaceId, load]
  )

  const onDrop = useCallback(
    (accepted: File[], rejected: FileRejection[]) => {
      if (rejected.length > 0) {
        setUploads((items) => [
          ...rejected.map(({ file, errors }) => ({
            id: crypto.randomUUID(),
            name: file.name,
            size: file.size,
            progress: 0,
            state: 'error' as const,
            error:
              errors[0]?.code === 'file-too-large'
                ? 'Larger than 10 MB.'
                : errors[0]?.code === 'file-invalid-type'
                  ? 'Only PDF and DOCX are supported.'
                  : errors[0]?.message ?? 'Not accepted.',
          })),
          ...items,
        ])
      }
      const nonEmpty = accepted.filter((file) => file.size > 0)
      if (nonEmpty.length) void uploadFiles(nonEmpty)
    },
    [uploadFiles]
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    disabled: !canEdit,
    maxSize: MAX_SIZE,
    multiple: true,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    },
  })

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? documents.filter((d) => d.filename.toLowerCase().includes(q)) : documents
  }, [documents, query])

  const openSummary = async (document: DocumentItem) => {
    setSummaryDoc(document)
    setSummary(null)
    setSummaryError('')
    setCopied(false)
    try {
      setSummary(await summarizeDocument(document.document_id))
    } catch (err) {
      setSummaryError(getErrorMessage(err, 'Could not summarize this document.'))
    }
  }

  const handleDownload = async (document: DocumentItem) => {
    setBusyId(document.document_id)
    try {
      await downloadDocument(document)
    } catch (err) {
      setError(getErrorMessage(err, 'Download failed.'))
    } finally {
      setBusyId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteDoc) return
    setDeleting(true)
    try {
      await deleteDocument(deleteDoc.document_id)
      setDocuments((items) => items.filter((d) => d.document_id !== deleteDoc.document_id))
      setDeleteDoc(null)
    } catch (err) {
      setError(getErrorMessage(err, 'Could not delete the document.'))
      setDeleteDoc(null)
    } finally {
      setDeleting(false)
    }
  }

  const totalChunks = documents.reduce((sum, d) => sum + (d.chunk_count || 0), 0)

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:py-10">
      <header className="animate-fade-up flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-violet-300">Knowledge base</p>
          <h1 className="mt-2 text-3xl font-bold text-white">Documents</h1>
          <p className="mt-2 text-sm text-gray-500">
            {documents.length} {documents.length === 1 ? 'document' : 'documents'} · {totalChunks} searchable chunks
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="glass flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm text-gray-300 transition hover:bg-white/[0.07]"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </header>

      {/* Upload zone */}
      {canEdit ? (
        <div
          {...getRootProps()}
          className={`animate-fade-up mt-6 cursor-pointer rounded-3xl border-2 border-dashed px-6 py-10 text-center transition ${
            isDragActive
              ? 'glow-ring border-violet-400/60 bg-violet-500/10'
              : 'border-white/10 bg-white/[0.02] hover:border-violet-400/40 hover:bg-violet-500/[0.04]'
          }`}
        >
          <input {...getInputProps()} />
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600/30 to-blue-600/20 text-violet-200 ring-1 ring-white/10">
            <UploadCloud size={26} />
          </div>
          <p className="mt-4 font-medium text-white">
            {isDragActive ? 'Drop to upload' : 'Drag & drop files here, or click to browse'}
          </p>
          <p className="mt-1.5 text-xs text-gray-500">PDF or DOCX · up to 10 MB each · multiple files allowed</p>
        </div>
      ) : (
        <p className="mt-6 rounded-2xl border border-white/10 bg-white/[0.02] px-5 py-4 text-sm text-gray-400">
          You have view-only access to this workspace. Ask an admin for editor access to upload documents.
        </p>
      )}

      {/* Upload queue */}
      {uploads.length > 0 && (
        <div className="mt-4 space-y-2">
          {uploads.map((item) => (
            <div key={item.id} className="glass flex items-center gap-3 rounded-xl px-4 py-3">
              {item.state === 'uploading' && <Loader2 size={17} className="shrink-0 animate-spin text-violet-300" />}
              {item.state === 'done' && <CheckCircle2 size={17} className="shrink-0 text-emerald-400" />}
              {item.state === 'error' && <AlertCircle size={17} className="shrink-0 text-red-400" />}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate text-sm text-white">{item.name}</p>
                  <span className="shrink-0 font-mono text-[11px] text-gray-500">
                    {item.state === 'uploading'
                      ? `${item.progress}%`
                      : item.state === 'done'
                        ? 'Uploaded · processing'
                        : formatBytes(item.size)}
                  </span>
                </div>
                {item.state === 'uploading' && (
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/5">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                )}
                {item.error && <p className="mt-1 text-xs text-red-300">{item.error}</p>}
              </div>
              {item.state !== 'uploading' && (
                <button
                  type="button"
                  aria-label="Dismiss"
                  onClick={() => setUploads((items) => items.filter((u) => u.id !== item.id))}
                  className="rounded-lg p-1.5 text-gray-500 hover:bg-white/10 hover:text-white"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Search */}
      <div className="relative mt-8">
        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search documents by name…"
          className="glass w-full rounded-xl py-3 pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/20"
        />
      </div>

      {/* Document grid */}
      {loading && documents.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-gray-500">
          <Loader2 size={18} className="animate-spin" /> Loading documents…
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center">
          <FileText size={30} className="mx-auto text-gray-700" />
          <p className="mt-3 text-sm text-gray-400">
            {documents.length === 0 ? 'No documents in this workspace yet.' : 'No documents match your search.'}
          </p>
        </div>
      ) : (
        <ul className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((document, i) => {
            const ready = document.status === 'completed'
            const processing = document.status === 'processing' || document.status === 'uploaded'

            return (
              <li
                key={document.document_id}
                style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                className="animate-fade-up glass group flex flex-col rounded-2xl p-5 transition hover:border-violet-400/25"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-mono text-[10px] font-bold uppercase ring-1 ${
                      document.file_type === 'pdf'
                        ? 'bg-red-500/10 text-red-300 ring-red-400/20'
                        : 'bg-blue-500/10 text-blue-300 ring-blue-400/20'
                    }`}
                  >
                    {document.file_type}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-white" title={document.filename}>
                      {document.filename}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {formatBytes(document.file_size)} · {timeAgo(document.created_at)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between">
                  <StatusBadge status={document.status} />
                  {ready && (
                    <span className="font-mono text-[11px] text-gray-500">{document.chunk_count} chunks</span>
                  )}
                </div>

                <div className="mt-5 flex items-center gap-2 border-t border-white/[0.05] pt-4">
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => onAskDocument(document)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600/80 to-blue-600/80 px-3 py-2 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-30"
                  >
                    <MessageSquare size={14} /> Ask
                  </button>
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={() => void openSummary(document)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-200 transition hover:bg-white/[0.06] disabled:opacity-30"
                  >
                    <Sparkles size={14} /> Summary
                  </button>
                  <button
                    type="button"
                    aria-label="Quiz"
                    title="Quiz me on this document"
                    disabled={!ready}
                    onClick={() => onQuizDocument(document)}
                    className="rounded-lg border border-white/10 p-2 text-gray-400 transition hover:border-fuchsia-400/30 hover:bg-fuchsia-500/10 hover:text-fuchsia-200 disabled:opacity-30"
                  >
                    <GraduationCap size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Preview"
                    title="Preview in Source Lens"
                    disabled={!ready}
                    onClick={() =>
                      setLensTarget({
                        documentId: document.document_id,
                        filename: document.filename,
                        fileType: document.file_type,
                      })
                    }
                    className="rounded-lg border border-white/10 p-2 text-gray-400 transition hover:border-violet-400/30 hover:bg-violet-500/10 hover:text-violet-200 disabled:opacity-30"
                  >
                    <ScanSearch size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Download"
                    title="Download"
                    disabled={busyId === document.document_id}
                    onClick={() => void handleDownload(document)}
                    className="rounded-lg border border-white/10 p-2 text-gray-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                  >
                    {busyId === document.document_id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      aria-label="Delete"
                      title={processing ? 'Wait until processing finishes' : 'Delete'}
                      disabled={processing}
                      onClick={() => setDeleteDoc(document)}
                      className="rounded-lg border border-white/10 p-2 text-gray-400 transition hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-30"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <SourceLens target={lensTarget} onClose={() => setLensTarget(null)} />

      {/* Summary modal */}
      <Modal
        open={summaryDoc !== null}
        onClose={() => setSummaryDoc(null)}
        title="AI summary"
        subtitle={summaryDoc?.filename}
        icon={<Sparkles size={18} />}
        width="max-w-2xl"
        footer={
          summary ? (
            <>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(summary.summary)
                  setCopied(true)
                }}
                className="flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-200 hover:bg-white/[0.06]"
              >
                {copied ? <CheckCircle2 size={15} className="text-emerald-400" /> : <Copy size={15} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              {summaryDoc && (
                <button
                  type="button"
                  onClick={() => {
                    const doc = summaryDoc
                    setSummaryDoc(null)
                    onAskDocument(doc)
                  }}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:brightness-110"
                >
                  <MessageSquare size={15} /> Ask about this document
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {summaryError ? (
          <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {summaryError}
          </div>
        ) : summary ? (
          <>
            {summary.partial && (
              <p className="mb-4 rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                Long document: this summary is based on a sample spread across the whole file.
              </p>
            )}
            <MarkdownContent content={summary.summary} />
          </>
        ) : (
          <div className="flex flex-col items-center py-12 text-center">
            <div className="animate-pulse-glow flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
              <Sparkles size={24} />
            </div>
            <p className="shimmer-text mt-5 text-sm font-medium">Reading the document and writing a summary…</p>
            <p className="mt-1 text-xs text-gray-600">This usually takes 20–60 seconds with the local model.</p>
          </div>
        )}
      </Modal>

      {/* Delete confirmation */}
      <Modal
        open={deleteDoc !== null}
        onClose={() => setDeleteDoc(null)}
        locked={deleting}
        title="Delete document?"
        subtitle={deleteDoc?.filename}
        icon={<Trash2 size={18} />}
        footer={
          <>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteDoc(null)}
              className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-200 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void confirmDelete()}
              className="flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-60"
            >
              {deleting && <Loader2 size={15} className="animate-spin" />}
              Delete permanently
            </button>
          </>
        }
      >
        <p className="text-sm leading-6 text-gray-400">
          The file and all of its searchable chunks will be removed from this workspace. The AI will no longer use
          it to answer questions. This can't be undone.
        </p>
      </Modal>
    </div>
  )
}
