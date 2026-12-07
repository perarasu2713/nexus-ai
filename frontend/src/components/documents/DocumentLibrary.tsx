
import { useEffect, useState } from 'react'
import {
  FileText,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Check,
} from 'lucide-react'

import {
  getDocuments,
  type DocumentItem,
} from '../../services/documentService'

interface DocumentLibraryProps {
  workspaceId: string
  selectedDocumentId: string | null
  onSelectDocument: (documentId: string) => void
}

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const DocumentLibrary = ({
  workspaceId,
  selectedDocumentId,
  onSelectDocument,
}: DocumentLibraryProps) => {
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchDocuments = async () => {
    try {
      setLoading(true)
      setError('')

      const response = await getDocuments(workspaceId)
      setDocuments(response.data)
    } catch (err) {
      console.error('Document loading failed:', err)
      setError('Unable to load documents. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void fetchDocuments()
  }, [workspaceId])

  const getStatusIcon = (status: string) => {
    switch (status.toLowerCase()) {
      case 'completed':
        return <CheckCircle2 size={15} />

      case 'processing':
        return <LoaderCircle size={15} className="animate-spin" />

      default:
        return <Clock3 size={15} />
    }
  }

  const getStatusStyle = (status: string) => {
    switch (status.toLowerCase()) {
      case 'completed':
        return 'text-emerald-400 bg-emerald-400/10'

      case 'processing':
        return 'text-amber-400 bg-amber-400/10'

      default:
        return 'text-slate-400 bg-slate-400/10'
    }
  }

  return (
    <section className="w-full rounded-2xl border border-white/10 bg-[#111116] p-5">

      {/* HEADER */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Document Library
          </h2>

          <p className="mt-1 text-sm text-gray-400">
            Select a completed document to chat with it.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchDocuments}
          disabled={loading}
          className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-300 transition hover:bg-white/5 disabled:opacity-50"
        >
          <RefreshCw
            size={15}
            className={loading ? 'animate-spin' : ''}
          />
          Refresh
        </button>
      </div>

      {/* LOADING */}
      {loading ? (
        <div className="flex justify-center py-12 text-violet-400">
          <LoaderCircle size={28} className="animate-spin" />
        </div>

      ) : error ? (

        /* ERROR */
        <div className="flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-400">
          <AlertCircle size={18} />
          {error}
        </div>

      ) : documents.length === 0 ? (

        /* EMPTY STATE */
        <div className="py-12 text-center">
          <FileText
            size={35}
            className="mx-auto mb-3 text-gray-500"
          />

          <p className="text-white">
            No documents found
          </p>

          <p className="mt-1 text-sm text-gray-500">
            Upload a PDF or DOCX to get started.
          </p>
        </div>

      ) : (

        /* DOCUMENT LIST */
        <div className="space-y-3">

          <div className="mb-4 text-sm text-gray-400">
            {documents.length} document(s) available
          </div>

          {documents.map((document) => {
            const isSelected =
              selectedDocumentId === document.document_id

            const isCompleted =
              document.status.toLowerCase() === 'completed'

            return (
              <button
                key={document.document_id}
                type="button"
                onClick={() =>
                  onSelectDocument(document.document_id)
                }
                disabled={!isCompleted}
                aria-pressed={isSelected}
                className={`flex w-full items-center justify-between gap-4 rounded-xl border p-4 text-left transition ${
                  isSelected
                    ? 'border-violet-500 bg-violet-500/10'
                    : 'border-white/10 bg-white/[0.02] hover:border-violet-500/30'
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >

                {/* FILE DETAILS */}
                <div className="flex min-w-0 items-center gap-3">

                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-violet-400">
                    <FileText size={21} />
                  </div>

                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">
                      {document.filename}
                    </p>

                    <p className="mt-1 text-xs text-gray-500">
                      {document.file_type.toUpperCase()}
                      {' · '}
                      {formatFileSize(document.file_size)}
                    </p>
                  </div>

                </div>

                {/* SELECTION AND STATUS */}
                <div className="flex shrink-0 items-center gap-2">

                  {isSelected && (
                    <span className="flex items-center gap-1 text-xs text-violet-400">
                      <Check size={14} />
                      Selected
                    </span>
                  )}

                  <div
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${getStatusStyle(document.status)}`}
                  >
                    {getStatusIcon(document.status)}
                    {document.status}
                  </div>

                </div>

              </button>
            )
          })}

        </div>
      )}

    </section>
  )
}

export default DocumentLibrary
