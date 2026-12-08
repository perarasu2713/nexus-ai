import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  FileText,
  Loader2,
  ScanSearch,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'

import { getDocument, Util, type PDFDocumentProxy, type RenderTask } from './pdf'
import {
  getDocumentChunk,
  getDocumentFile,
  type DocumentChunk,
} from '../../services/documentService'
import { getErrorMessage } from '../../utils/apiError'

/** What to open: a whole document, or one cited passage inside it. */
export interface LensTarget {
  documentId: string
  filename: string
  fileType?: string
  chunkId?: string
  pageNumber?: number | null
  /** Citation number shown in the answer, e.g. 2 for [2]. */
  index?: number
  similarity?: number
}

interface SourceLensProps {
  target: LensTarget | null
  onClose: () => void
}

interface Highlight {
  left: number
  top: number
  width: number
  height: number
}

const MIN_ZOOM = 0.6
const MAX_ZOOM = 2.5
// Text runs shorter than this are too common to highlight reliably.
const MIN_MATCH_LENGTH = 6

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '')

const isPdf = (target: LensTarget) =>
  (target.fileType ?? target.filename.split('.').pop() ?? '').toLowerCase() === 'pdf'

export default function SourceLens({ target, onClose }: SourceLensProps) {
  const [chunk, setChunk] = useState<DocumentChunk | null>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [pageCount, setPageCount] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [loading, setLoading] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [error, setError] = useState('')
  const [highlights, setHighlights] = useState<Highlight[]>([])
  const [pageSize, setPageSize] = useState({ width: 0, height: 0 })
  const [containerWidth, setContainerWidth] = useState(0)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const renderTaskRef = useRef<RenderTask | null>(null)
  const firstHighlightRef = useRef<HTMLDivElement>(null)

  const citedPage = chunk?.page_number ?? target?.pageNumber ?? null
  const showPdf = target !== null && isPdf(target)

  // ---------- load document + passage ----------

  useEffect(() => {
    if (!target) return

    let cancelled = false
    let loadingTask: ReturnType<typeof getDocument> | null = null

    setChunk(null)
    setPdf(null)
    setFileBytes(null)
    setHighlights([])
    setError('')
    setZoom(1)
    setPageCount(0)
    setPageNumber(target.pageNumber ?? 1)
    setLoading(true)

    const load = async () => {
      try {
        const passage = target.chunkId
          ? await getDocumentChunk(target.documentId, target.chunkId)
          : null
        if (cancelled) return
        setChunk(passage)
        if (passage?.page_number) setPageNumber(passage.page_number)

        if (isPdf(target)) {
          const bytes = await getDocumentFile(target.documentId)
          if (cancelled) return
          setFileBytes(bytes)
          // pdf.js takes ownership of the buffer it is given: pass a copy.
          loadingTask = getDocument({ data: bytes.slice(0) })
          const loadedPdf = await loadingTask.promise
          if (cancelled) return
          setPdf(loadedPdf)
          setPageCount(loadedPdf.numPages)
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, 'Could not open this source.'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()

    return () => {
      cancelled = true
      renderTaskRef.current?.cancel()
      if (loadingTask) void loadingTask.destroy()
    }
  }, [target])

  // ---------- keep the page fitted to the panel width ----------

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [target])

  // ---------- render page + highlights ----------

  useEffect(() => {
    if (!pdf || loading || !canvasRef.current || containerWidth === 0) return

    let cancelled = false

    const render = async () => {
      setRendering(true)
      try {
        const page = await pdf.getPage(Math.min(Math.max(pageNumber, 1), pdf.numPages))
        const base = page.getViewport({ scale: 1 })
        const fitScale = Math.max((containerWidth - 48) / base.width, 0.2)
        const viewport = page.getViewport({ scale: fitScale * zoom })
        const ratio = window.devicePixelRatio || 1

        const canvas = canvasRef.current
        if (!canvas || cancelled) return
        canvas.width = Math.floor(viewport.width * ratio)
        canvas.height = Math.floor(viewport.height * ratio)
        canvas.style.width = `${viewport.width}px`
        canvas.style.height = `${viewport.height}px`
        setPageSize({ width: viewport.width, height: viewport.height })

        renderTaskRef.current?.cancel()
        const task = page.render({
          canvas,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        })
        renderTaskRef.current = task
        await task.promise
        if (cancelled) return

        // Highlight the text runs of this page that belong to the cited passage.
        if (chunk && (chunk.page_number == null || chunk.page_number === pageNumber)) {
          const passage = normalize(chunk.content)
          const content = await page.getTextContent()
          const rects: Highlight[] = []

          for (const item of content.items) {
            if (!('str' in item)) continue
            const text = normalize(item.str)
            if (text.length < MIN_MATCH_LENGTH || !passage.includes(text)) continue

            const tx = Util.transform(viewport.transform, item.transform)
            const height = Math.hypot(tx[2], tx[3])
            rects.push({
              left: tx[4] - 2,
              top: tx[5] - height - 1,
              width: item.width * viewport.scale + 4,
              height: height + 4,
            })
          }

          if (!cancelled) setHighlights(rects)
        } else if (!cancelled) {
          setHighlights([])
        }
      } catch (err) {
        const name = (err as { name?: string } | null)?.name
        if (!cancelled && name !== 'RenderingCancelledException') {
          setError(getErrorMessage(err, 'Could not render this page.'))
        }
      } finally {
        if (!cancelled) setRendering(false)
      }
    }

    void render()

    return () => {
      cancelled = true
    }
  }, [pdf, pageNumber, zoom, containerWidth, chunk, loading])

  // Bring the first highlight into view.
  useEffect(() => {
    if (highlights.length === 0) return
    firstHighlightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [highlights])

  // ---------- controls ----------

  const goToPage = useCallback(
    (next: number) => {
      if (pageCount === 0) return
      setPageNumber(Math.min(Math.max(next, 1), pageCount))
    },
    [pageCount]
  )

  useEffect(() => {
    if (!target) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight') goToPage(pageNumber + 1)
      if (event.key === 'ArrowLeft') goToPage(pageNumber - 1)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [target, onClose, goToPage, pageNumber])

  const download = async () => {
    if (!target) return
    try {
      const bytes = fileBytes ?? (await getDocumentFile(target.documentId))
      const url = URL.createObjectURL(new Blob([bytes]))
      const link = document.createElement('a')
      link.href = url
      link.download = target.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(getErrorMessage(err, 'Download failed.'))
    }
  }

  if (!target) return null

  const onCitedPage = citedPage != null && citedPage === pageNumber

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Source: ${target.filename}`}
        className="animate-slide-in glass-strong relative flex h-full w-full max-w-[920px] flex-col border-y-0 border-r-0 shadow-2xl shadow-black/60"
      >
        {/* Header */}
        <header className="flex items-start gap-3 border-b border-white/[0.06] px-5 py-4">
          <div className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-cyan-500 shadow-lg shadow-violet-900/50">
            <ScanSearch size={19} className="text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-violet-300">
              Source Lens{target.index ? ` · citation [${target.index}]` : ''}
            </p>
            <h2 className="mt-0.5 truncate text-base font-semibold text-white" title={target.filename}>
              {target.filename}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-gray-500">
              {citedPage != null && <span>Cited on page {citedPage}</span>}
              {typeof target.similarity === 'number' && (
                <span className="text-cyan-300/80">match score {target.similarity.toFixed(2)}</span>
              )}
              {highlights.length > 0 && onCitedPage && (
                <span className="text-violet-300">{highlights.length} highlighted lines</span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void download()}
            aria-label="Download original"
            title="Download original"
            className="rounded-lg p-2 text-gray-400 transition hover:bg-white/10 hover:text-white"
          >
            <Download size={17} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-gray-400 transition hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </header>

        {/* Cited passage */}
        {chunk && (
          <div className="border-b border-white/[0.06] px-5 py-3">
            <details open={!showPdf} className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-gray-400 hover:text-gray-200">
                <FileText size={13} className="text-violet-300" />
                Cited passage
                <span className="text-violet-300 group-open:hidden">Show</span>
                <span className="hidden text-violet-300 group-open:inline">Hide</span>
              </summary>
              <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border-l-2 border-violet-400/70 bg-violet-500/[0.07] px-4 py-3 text-sm leading-6 text-gray-200">
                {chunk.content}
              </p>
            </details>
          </div>
        )}

        {/* Toolbar */}
        {showPdf && pdf && (
          <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-5 py-2.5">
            <div className="flex items-center rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => goToPage(pageNumber - 1)}
                disabled={pageNumber <= 1}
                aria-label="Previous page"
                className="p-1.5 text-gray-300 transition hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[88px] text-center font-mono text-xs text-gray-300">
                {pageNumber} / {pageCount}
              </span>
              <button
                type="button"
                onClick={() => goToPage(pageNumber + 1)}
                disabled={pageNumber >= pageCount}
                aria-label="Next page"
                className="p-1.5 text-gray-300 transition hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="flex items-center rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, +(z - 0.2).toFixed(1)))}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Zoom out"
                className="p-1.5 text-gray-300 transition hover:bg-white/10 disabled:opacity-30"
              >
                <ZoomOut size={15} />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="min-w-[56px] font-mono text-xs text-gray-300 hover:text-white"
                title="Fit to width"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.2).toFixed(1)))}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Zoom in"
                className="p-1.5 text-gray-300 transition hover:bg-white/10 disabled:opacity-30"
              >
                <ZoomIn size={15} />
              </button>
            </div>

            {citedPage != null && !onCitedPage && (
              <button
                type="button"
                onClick={() => goToPage(citedPage)}
                className="flex items-center gap-1.5 rounded-lg border border-violet-400/30 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-200 transition hover:bg-violet-500/20"
              >
                <Crosshair size={13} /> Back to cited page
              </button>
            )}

            {rendering && <Loader2 size={15} className="ml-auto animate-spin text-violet-300" />}
          </div>
        )}

        {/* Body */}
        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto bg-black/30">
          {error ? (
            <div className="m-6 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
            </div>
          ) : loading ? (
            <div className="flex h-full flex-col items-center justify-center gap-4">
              <div className="animate-pulse-glow flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
                <ScanSearch size={24} />
              </div>
              <p className="shimmer-text text-sm font-medium">Locating the source…</p>
            </div>
          ) : showPdf ? (
            <div className="flex min-w-fit justify-center p-6">
              <div
                className="relative rounded-md bg-white shadow-2xl shadow-black/70 ring-1 ring-white/10"
                style={{ width: pageSize.width || undefined, height: pageSize.height || undefined }}
              >
                <canvas ref={canvasRef} className="block rounded-md" />
                {onCitedPage &&
                  highlights.map((h, i) => (
                    <div
                      key={i}
                      ref={i === 0 ? firstHighlightRef : undefined}
                      className="lens-highlight pointer-events-none absolute rounded-[3px]"
                      style={{ left: h.left, top: h.top, width: h.width, height: h.height, animationDelay: `${Math.min(i, 12) * 40}ms` }}
                    />
                  ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-2xl p-6">
              <div className="glass rounded-2xl p-6">
                <p className="mb-3 flex items-center gap-2 text-xs text-gray-500">
                  <FileText size={14} className="text-blue-300" />
                  Word documents have no fixed pages, so the cited passage is shown as text.
                </p>
                {chunk ? (
                  <p className="whitespace-pre-wrap rounded-xl bg-violet-500/[0.08] px-4 py-3 text-[15px] leading-7 text-gray-100 ring-1 ring-violet-400/30">
                    {chunk.content}
                  </p>
                ) : (
                  <p className="text-sm text-gray-400">
                    Open a citation from a chat answer to see the exact passage, or download the file to read it in full.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="border-t border-white/[0.06] px-5 py-2.5 text-center font-mono text-[10px] text-gray-600">
          Rendered privately in your browser · ← → to change page · Esc to close
        </footer>
      </aside>
    </div>
  )
}
