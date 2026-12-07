
import { useRef, useState } from 'react'
import { FileUp, FileText, X, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react'
import { uploadDocument } from '../../services/uploadService'

interface DocumentUploadProps {
  workspaceId: string
  onUploadComplete: () => void
}

export default function DocumentUpload({
  workspaceId,
  onUploadComplete,
}: DocumentUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const handleFileSelect = (file?: File) => {
    setError('')
    setSuccess('')

    if (!file) return

    const extension = file.name.split('.').pop()?.toLowerCase()

    if (!['pdf', 'docx'].includes(extension || '')) {
      setError('Only PDF and DOCX files are supported.')
      return
    }

    if (file.size > 10 * 1024 * 1024) {
      setError('File size must not exceed 10 MB.')
      return
    }

    if (file.size === 0) {
      setError('The selected file is empty.')
      return
    }

    setSelectedFile(file)
  }

  const handleUpload = async () => {
    if (!selectedFile) return

    setUploading(true)
    setError('')
    setSuccess('')

    try {
      const response = await uploadDocument(
        selectedFile,
        workspaceId,
        
      )

      if (!response.success) {
        throw new Error('Document upload failed.')
      }

      setSuccess(
        `${response.data.filename} uploaded successfully. ${response.data.total_chunks} chunks processed.`
      )

      setSelectedFile(null)

      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }

      onUploadComplete()
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Something went wrong during upload.'

      setError(message)
    } finally {
      setUploading(false)
    }
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-[#111116] p-5">
      <div className="mb-5 flex items-center gap-3">
        <div className="rounded-xl bg-violet-500/15 p-3 text-violet-400">
          <FileUp size={22} />
        </div>

        <div>
          <h2 className="text-lg font-semibold text-white">
            Upload Documents
          </h2>
          <p className="text-sm text-gray-500">
            Add PDF and DOCX files to your knowledge base.
          </p>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx"
        className="hidden"
        onChange={(event) =>
          handleFileSelect(event.target.files?.[0])
        }
      />

      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          handleFileSelect(event.dataTransfer.files?.[0])
        }}
        onClick={() => fileInputRef.current?.click()}
        className="cursor-pointer rounded-xl border-2 border-dashed border-white/10 bg-white/[0.02] px-5 py-9 text-center transition hover:border-violet-500/50 hover:bg-violet-500/[0.04]"
      >
        <FileUp className="mx-auto mb-3 text-violet-400" size={34} />

        <p className="font-medium text-white">
          Click to browse or drag and drop
        </p>

        <p className="mt-2 text-xs text-gray-500">
          PDF or DOCX · Maximum file size 10 MB
        </p>
      </div>

      {selectedFile && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex min-w-0 items-center gap-3">
            <FileText className="shrink-0 text-violet-400" size={22} />

            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">
                {selectedFile.name}
              </p>
              <p className="text-xs text-gray-500">
                {(selectedFile.size / 1024).toFixed(1)} KB
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={uploading}
            onClick={() => {
              setSelectedFile(null)
              if (fileInputRef.current) {
                fileInputRef.current.value = ''
              }
            }}
            className="rounded-lg p-2 text-gray-400 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>
      )}

      {error && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-400">
          <AlertCircle size={18} />
          {error}
        </div>
      )}

      {success && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-400">
          <CheckCircle2 size={18} />
          {success}
        </div>
      )}

      <button
        type="button"
        onClick={handleUpload}
        disabled={!selectedFile || uploading}
        className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {uploading ? (
          <>
            <Loader2 size={18} className="animate-spin" />
            Processing document...
          </>
        ) : (
          <>
            <FileUp size={18} />
            Upload Document
          </>
        )}
      </button>
    </section>
  )
}
