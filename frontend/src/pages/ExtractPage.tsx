import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  BadgeCheck,
  Braces,
  Briefcase,
  Check,
  CircleAlert,
  Clock,
  Download,
  FileText,
  Loader2,
  Minus,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Table2,
  Trash2,
  UserSearch,
  Wand2,
  X,
} from 'lucide-react'

import SourceLens, { type LensTarget } from '../components/viewer/SourceLens'
import { confidenceTone } from '../components/chat/RagXRay'
import { getDocuments, type DocumentItem } from '../services/documentService'
import {
  runExtraction,
  toCsv,
  type ExtractCell,
  type ExtractField,
  type ExtractStats,
} from '../services/extractService'

interface ExtractPageProps {
  workspaceId: string
  workspaceName: string
  onGoToDocuments: () => void
}

interface Template {
  id: string
  name: string
  description: string
  icon: typeof Briefcase
  fields: ExtractField[]
  custom?: boolean
}

type RowState = 'queued' | 'running' | 'done' | 'error'

interface Row {
  document_id: string
  filename: string
  state: RowState
  cells: Record<string, ExtractCell>
  ms?: number
  error?: string
}

const MAX_FIELDS = 10
const MAX_DOCUMENTS = 25
const STORAGE_KEY = 'nexus_extract_templates_v1'

const BUILT_IN: Template[] = [
  {
    id: 'resume',
    name: 'Resume screening',
    description: 'Shortlist candidates in seconds',
    icon: UserSearch,
    fields: [
      { name: 'Full name', hint: '' },
      { name: 'Email', hint: '' },
      { name: 'Phone', hint: '' },
      { name: 'Education', hint: 'degree, college and CGPA or percentage' },
      { name: 'Key skills', hint: 'technical skills and tools' },
      { name: 'Projects', hint: 'project titles only' },
      { name: 'Certifications', hint: '' },
      { name: 'Experience', hint: 'internships or jobs with company names' },
    ],
  },
  {
    id: 'invoice',
    name: 'Invoices',
    description: 'Accounts payable, without typing',
    icon: Receipt,
    fields: [
      { name: 'Invoice number', hint: '' },
      { name: 'Vendor', hint: 'company that issued the invoice' },
      { name: 'Invoice date', hint: '' },
      { name: 'Due date', hint: '' },
      { name: 'Total amount', hint: 'with currency' },
      { name: 'Tax amount', hint: 'GST / VAT' },
      { name: 'Payment terms', hint: '' },
    ],
  },
  {
    id: 'contract',
    name: 'Contract review',
    description: 'Key terms from every agreement',
    icon: ScrollText,
    fields: [
      { name: 'Parties', hint: 'all parties to the agreement' },
      { name: 'Effective date', hint: '' },
      { name: 'Term', hint: 'duration of the agreement' },
      { name: 'Renewal', hint: 'automatic or manual renewal terms' },
      { name: 'Termination notice', hint: 'notice period to terminate' },
      { name: 'Payment terms', hint: '' },
      { name: 'Liability cap', hint: 'limitation of liability' },
      { name: 'Governing law', hint: 'jurisdiction' },
    ],
  },
  {
    id: 'policy',
    name: 'Policy & compliance',
    description: 'Obligations, owners and deadlines',
    icon: ShieldCheck,
    fields: [
      { name: 'Policy name', hint: '' },
      { name: 'Owner', hint: 'responsible team or person' },
      { name: 'Effective date', hint: '' },
      { name: 'Applies to', hint: 'scope: who or what it covers' },
      { name: 'Key obligations', hint: 'what must be done' },
      { name: 'Deadlines', hint: 'dates or time limits' },
      { name: 'Penalties', hint: 'consequences of non-compliance' },
    ],
  },
]

function loadCustomTemplates(): Template[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const list = raw ? (JSON.parse(raw) as { id: string; name: string; fields: ExtractField[] }[]) : []
    return list
      .filter((t) => t && typeof t.name === 'string' && Array.isArray(t.fields))
      .map((t) => ({ ...t, description: 'Your saved template', icon: Sparkles, custom: true }))
  } catch {
    return []
  }
}

function saveCustomTemplates(list: Template[]) {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(list.map(({ id, name, fields }) => ({ id, name, fields })))
    )
  } catch {
    // Storage unavailable (private mode): templates just won't persist.
  }
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  const seconds = ms / 1000
  return seconds < 60 ? `${seconds.toFixed(1)}s` : `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`
}

function lensFor(cell: ExtractCell): LensTarget | null {
  const c = cell.citation
  if (!c) return null
  return {
    documentId: c.document_id,
    filename: c.filename,
    chunkId: c.chunk_id,
    pageNumber: c.page_number,
    index: c.index,
  }
}

const STATUS_STYLE: Record<ExtractCell['status'], { icon: typeof Check; label: string; tone: string; cell: string }> = {
  verified: {
    icon: BadgeCheck,
    label: 'Verified in source',
    tone: 'text-emerald-300',
    cell: 'hover:border-emerald-400/40 hover:bg-emerald-500/[0.06]',
  },
  check: {
    icon: CircleAlert,
    label: 'Needs review: not found word-for-word in the source',
    tone: 'text-amber-300',
    cell: 'border-amber-400/20 bg-amber-500/[0.05] hover:border-amber-400/50',
  },
  missing: {
    icon: Minus,
    label: 'Not in this document',
    tone: 'text-gray-600',
    cell: '',
  },
}

export default function ExtractPage({ workspaceId, workspaceName, onGoToDocuments }: ExtractPageProps) {
  const [customTemplates, setCustomTemplates] = useState<Template[]>(() => loadCustomTemplates())
  const [templateId, setTemplateId] = useState('resume')
  const [fields, setFields] = useState<ExtractField[]>(BUILT_IN[0].fields)
  const [saving, setSaving] = useState(false)
  const [templateName, setTemplateName] = useState('')

  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [documentsLoading, setDocumentsLoading] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const [running, setRunning] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [columns, setColumns] = useState<string[]>([])
  const [stats, setStats] = useState<ExtractStats | null>(null)
  const [error, setError] = useState('')
  const [stopped, setStopped] = useState(false)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(Date.now())

  const [query, setQuery] = useState('')
  const [reviewOnly, setReviewOnly] = useState(false)
  const [copied, setCopied] = useState(false)
  const [lensTarget, setLensTarget] = useState<LensTarget | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const templates = useMemo(() => [...BUILT_IN, ...customTemplates], [customTemplates])

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    let cancelled = false
    setDocumentsLoading(true)
    getDocuments(workspaceId)
      .then((response) => {
        if (cancelled) return
        const ready = response.data.filter((d) => d.status === 'completed')
        setDocuments(ready)
        setSelected(new Set(ready.slice(0, MAX_DOCUMENTS).map((d) => d.document_id)))
      })
      .catch(() => {
        if (!cancelled) setError('Could not load your documents.')
      })
      .finally(() => {
        if (!cancelled) setDocumentsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [workspaceId])

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [running])

  // ---------- fields & templates ----------

  const pickTemplate = (template: Template) => {
    setTemplateId(template.id)
    setFields(template.fields.map((f) => ({ ...f })))
    setSaving(false)
  }

  const updateField = (index: number, patch: Partial<ExtractField>) => {
    setTemplateId('')
    setFields((list) => list.map((f, i) => (i === index ? { ...f, ...patch } : f)))
  }

  const removeField = (index: number) => {
    setTemplateId('')
    setFields((list) => list.filter((_, i) => i !== index))
  }

  const addField = () => {
    if (fields.length >= MAX_FIELDS) return
    setTemplateId('')
    setFields((list) => [...list, { name: '', hint: '' }])
  }

  const cleanFields = useMemo(() => {
    const seen = new Set<string>()
    return fields
      .map((f) => ({ name: f.name.trim().slice(0, 40), hint: f.hint.trim().slice(0, 160) }))
      .filter((f) => {
        const key = f.name.toLowerCase()
        if (!f.name || seen.has(key)) return false
        seen.add(key)
        return true
      })
  }, [fields])

  const saveTemplate = () => {
    const name = templateName.trim().slice(0, 40)
    if (!name || cleanFields.length === 0) return
    const template: Template = {
      id: `custom-${Date.now()}`,
      name,
      description: 'Your saved template',
      icon: Sparkles,
      fields: cleanFields,
      custom: true,
    }
    const next = [...customTemplates, template]
    setCustomTemplates(next)
    saveCustomTemplates(next)
    setTemplateId(template.id)
    setSaving(false)
    setTemplateName('')
  }

  const deleteTemplate = (id: string) => {
    const next = customTemplates.filter((t) => t.id !== id)
    setCustomTemplates(next)
    saveCustomTemplates(next)
    if (templateId === id) setTemplateId('')
  }

  // ---------- documents ----------

  const toggleDocument = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else if (next.size < MAX_DOCUMENTS) next.add(id)
      return next
    })
  }

  const allSelected = documents.length > 0 && documents.slice(0, MAX_DOCUMENTS).every((d) => selected.has(d.document_id))

  // ---------- run ----------

  const start = async () => {
    if (running || cleanFields.length === 0 || selected.size === 0) return

    const order = documents.filter((d) => selected.has(d.document_id))
    setColumns(cleanFields.map((f) => f.name))
    setRows(order.map((d) => ({ document_id: d.document_id, filename: d.filename, state: 'queued', cells: {} })))
    setStats(null)
    setError('')
    setStopped(false)
    setQuery('')
    setReviewOnly(false)
    setStartedAt(Date.now())
    setNow(Date.now())
    setRunning(true)

    const controller = new AbortController()
    abortRef.current = controller

    let finished = false
    const patchRow = (id: string, patch: Partial<Row>) =>
      setRows((list) => list.map((r) => (r.document_id === id ? { ...r, ...patch } : r)))

    try {
      await runExtraction(
        { workspace_id: workspaceId, fields: cleanFields, document_ids: order.map((d) => d.document_id) },
        (event) => {
          if (event.type === 'start') {
            // The server decides the final order and the documents it may read.
            setColumns(event.fields)
            setRows(
              event.documents.map((d) => ({ document_id: d.document_id, filename: d.filename, state: 'queued', cells: {} }))
            )
          } else if (event.type === 'row_start') patchRow(event.document_id, { state: 'running' })
          else if (event.type === 'row') patchRow(event.document_id, { state: 'done', cells: event.cells, ms: event.ms })
          else if (event.type === 'row_error') patchRow(event.document_id, { state: 'error', error: event.detail })
          else if (event.type === 'done') {
            finished = true
            setStats(event.stats)
          } else if (event.type === 'error') {
            finished = true
            setError(event.detail)
          }
        },
        controller.signal
      )
      if (!finished) setError('The connection ended before every document was processed. Finished rows are kept below.')
    } catch (err) {
      if (controller.signal.aborted) setStopped(true)
      else setError(err instanceof Error ? err.message : 'Extraction failed.')
    } finally {
      abortRef.current = null
      setRunning(false)
      setRows((list) => list.map((r) => (r.state === 'running' ? { ...r, state: 'queued' } : r)))
    }
  }

  // ---------- results ----------

  const doneRows = rows.filter((r) => r.state === 'done')
  const live = useMemo(() => {
    const counts = { verified: 0, check: 0, missing: 0 }
    for (const row of doneRows) for (const c of columns) {
      const cell = row.cells[c]
      if (cell) counts[cell.status] += 1
    }
    const filled = counts.verified + counts.check
    return { ...counts, rate: filled ? Math.round((100 * counts.verified) / filled) : null }
  }, [doneRows, columns])

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (reviewOnly && !(row.state === 'error' || columns.some((c) => row.cells[c]?.status === 'check'))) return false
      if (!q) return true
      if (row.filename.toLowerCase().includes(q)) return true
      return columns.some((c) => row.cells[c]?.value.toLowerCase().includes(q))
    })
  }, [rows, columns, query, reviewOnly])

  const exportCsv = (withEvidence: boolean) => {
    const csv = toCsv(columns, doneRows, withEvidence)
    const name = `${workspaceName || 'nexus'}-extraction${withEvidence ? '-with-evidence' : ''}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${name || 'extraction'}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const copyJson = async () => {
    const data = doneRows.map((row) => ({
      document: row.filename,
      ...Object.fromEntries(columns.map((c) => [c, row.cells[c]?.value ?? ''])),
    }))
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2))
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('Could not copy to the clipboard.')
    }
  }

  const hasResults = rows.length > 0
  const progress = rows.length ? (rows.filter((r) => r.state === 'done' || r.state === 'error').length / rows.length) * 100 : 0
  const elapsed = stats ? stats.total_ms : startedAt ? now - startedAt : 0
  const tone = live.rate != null ? confidenceTone(live.rate) : null
  const canRun = !running && cleanFields.length > 0 && selected.size > 0

  return (
    <div className="mx-auto w-full max-w-[1500px] px-5 py-8 sm:px-8 lg:py-10">
      {/* Hero */}
      <section className="animate-fade-up relative overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-br from-amber-500/10 via-fuchsia-600/10 to-violet-600/10 p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-fuchsia-500/20 blur-[90px]" />
        <div className="relative flex flex-wrap items-start gap-5">
          <div className="relative">
            <div className={`absolute inset-0 rounded-2xl bg-fuchsia-400/40 blur-xl ${running ? 'animate-pulse' : 'opacity-0'}`} />
            <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 via-fuchsia-500 to-violet-600 shadow-xl shadow-fuchsia-900/40">
              <Table2 size={28} className="text-white" />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-fuchsia-300">Extraction Studio · documents → data</p>
            <h1 className="mt-1 text-3xl font-bold text-white">
              Turn every document into a <span className="text-gradient">verified spreadsheet</span>.
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-gray-400">
              Choose the fields you need. NEXUS reads each document, fills one row per document, cites the exact passage
              behind every value and checks it word for word. Click any cell to see the proof, then export to Excel.
            </p>
          </div>
        </div>
      </section>

      {/* Setup */}
      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Template + fields */}
        <section className="glass rounded-3xl p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-white">
            <Wand2 size={16} className="text-fuchsia-300" /> 1 · What to extract
          </p>

          <div className="mt-4 grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
            {templates.map((t) => {
              const Icon = t.icon
              const active = templateId === t.id
              return (
                <div key={t.id} className="relative">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => pickTemplate(t)}
                    className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition disabled:opacity-60 ${
                      active
                        ? 'border-fuchsia-400/50 bg-fuchsia-500/10 shadow-[0_0_24px_-8px_rgb(217_70_239/0.6)]'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/20'
                    }`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-fuchsia-500/25 text-fuchsia-100' : 'bg-white/[0.05] text-gray-400'}`}>
                      <Icon size={17} />
                    </span>
                    <span className="min-w-0 pr-5">
                      <span className="block truncate text-sm font-semibold text-white">{t.name}</span>
                      <span className="block truncate text-xs text-gray-500">{t.description}</span>
                    </span>
                  </button>
                  {t.custom && !running && (
                    <button
                      type="button"
                      onClick={() => deleteTemplate(t.id)}
                      aria-label={`Delete template ${t.name}`}
                      className="absolute right-2 top-2 rounded-md p-1 text-gray-600 transition hover:bg-white/10 hover:text-rose-300"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <div className="mt-5 space-y-2">
            <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)_32px] gap-2 px-1 font-mono text-[10px] uppercase tracking-wider text-gray-500">
              <span>Field</span>
              <span>Hint for the AI (optional)</span>
              <span />
            </div>
            {fields.map((field, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)_32px] gap-2">
                <input
                  value={field.name}
                  disabled={running}
                  maxLength={40}
                  onChange={(e) => updateField(index, { name: e.target.value })}
                  placeholder="e.g. Total amount"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-fuchsia-400/40 disabled:opacity-60"
                />
                <input
                  value={field.hint}
                  disabled={running}
                  maxLength={160}
                  onChange={(e) => updateField(index, { hint: e.target.value })}
                  placeholder="optional"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-gray-300 outline-none transition placeholder:text-gray-600 focus:border-fuchsia-400/40 disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={running}
                  onClick={() => removeField(index)}
                  aria-label="Remove field"
                  className="flex items-center justify-center rounded-xl text-gray-500 transition hover:bg-white/10 hover:text-rose-300 disabled:opacity-40"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={addField}
              disabled={running || fields.length >= MAX_FIELDS}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-xs font-medium text-gray-300 transition hover:border-fuchsia-400/30 hover:text-white disabled:opacity-40"
            >
              <Plus size={14} /> Add field
            </button>
            <span className="font-mono text-[10px] text-gray-600">
              {cleanFields.length}/{MAX_FIELDS} fields
            </span>

            {saving ? (
              <div className="ml-auto flex items-center gap-2">
                <input
                  autoFocus
                  value={templateName}
                  maxLength={40}
                  onChange={(e) => setTemplateName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveTemplate()
                    if (e.key === 'Escape') setSaving(false)
                  }}
                  placeholder="Template name"
                  className="w-44 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white outline-none focus:border-fuchsia-400/40"
                />
                <button
                  type="button"
                  onClick={saveTemplate}
                  disabled={!templateName.trim() || cleanFields.length === 0}
                  className="rounded-xl bg-fuchsia-500/20 px-3 py-2 text-xs font-semibold text-fuchsia-100 transition hover:bg-fuchsia-500/30 disabled:opacity-40"
                >
                  Save
                </button>
                <button type="button" onClick={() => setSaving(false)} aria-label="Cancel" className="rounded-lg p-1.5 text-gray-500 hover:text-white">
                  <X size={14} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSaving(true)}
                disabled={running || cleanFields.length === 0}
                className="ml-auto flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-gray-400 transition hover:bg-white/5 hover:text-white disabled:opacity-40"
              >
                <Save size={14} /> Save as template
              </button>
            )}
          </div>
        </section>

        {/* Documents + run */}
        <section className="glass flex flex-col rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-2 text-sm font-semibold text-white">
              <FileText size={16} className="text-amber-300" /> 2 · From which documents
            </p>
            {documents.length > 0 && (
              <button
                type="button"
                disabled={running}
                onClick={() =>
                  setSelected(allSelected ? new Set() : new Set(documents.slice(0, MAX_DOCUMENTS).map((d) => d.document_id)))
                }
                className="text-xs font-medium text-fuchsia-300 transition hover:text-fuchsia-100 disabled:opacity-40"
              >
                {allSelected ? 'Clear all' : 'Select all'}
              </button>
            )}
          </div>

          <div className="mt-4 max-h-[300px] min-h-[120px] flex-1 space-y-1.5 overflow-y-auto pr-1">
            {documentsLoading ? (
              <p className="flex items-center gap-2 text-sm text-gray-500">
                <Loader2 size={14} className="animate-spin" /> Loading documents…
              </p>
            ) : documents.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 p-5 text-center">
                <p className="text-sm text-gray-400">No ready documents in this workspace yet.</p>
                <button type="button" onClick={onGoToDocuments} className="mt-2 text-sm font-semibold text-fuchsia-300 hover:text-fuchsia-100">
                  Upload documents →
                </button>
              </div>
            ) : (
              documents.map((d) => {
                const checked = selected.has(d.document_id)
                return (
                  <label
                    key={d.document_id}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition ${
                      checked ? 'border-amber-400/30 bg-amber-500/[0.06]' : 'border-white/[0.06] hover:border-white/15'
                    } ${running ? 'pointer-events-none opacity-60' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDocument(d.document_id)}
                      className="h-4 w-4 accent-fuchsia-500"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm text-gray-200">{d.filename}</span>
                    <span className="shrink-0 font-mono text-[10px] text-gray-500">{d.chunk_count} chunks</span>
                  </label>
                )
              })
            )}
          </div>

          <div className="mt-4 border-t border-white/[0.06] pt-4">
            <p className="font-mono text-[11px] text-gray-500">
              {cleanFields.length} fields × {selected.size} documents = {cleanFields.length * selected.size} cells · one local AI
              call per document
            </p>
            {running ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/15"
              >
                <Square size={14} fill="currentColor" /> Stop extraction
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void start()}
                disabled={!canRun}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 via-fuchsia-500 to-violet-600 px-6 py-3 text-sm font-semibold text-white shadow-xl shadow-fuchsia-900/40 transition hover:brightness-110 disabled:opacity-40"
              >
                {hasResults ? <RotateCcw size={16} /> : <Sparkles size={16} />}
                {hasResults ? 'Extract again' : 'Extract to table'}
              </button>
            )}
          </div>
        </section>
      </div>

      {(error || stopped) && (
        <div
          role="alert"
          className={`mt-5 flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
            stopped ? 'border-amber-400/20 bg-amber-400/10 text-amber-200' : 'border-red-500/20 bg-red-500/10 text-red-300'
          }`}
        >
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          {stopped ? 'Extraction stopped. Finished rows are kept below.' : error}
        </div>
      )}

      {/* Results */}
      {hasResults && (
        <section className="glass mt-6 overflow-hidden rounded-3xl">
          {/* progress */}
          <div className="h-1 w-full bg-white/[0.04]">
            <div
              className="h-full bg-gradient-to-r from-amber-400 via-fuchsia-500 to-violet-500 transition-all duration-700"
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-5 py-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-white">
              <Table2 size={16} className="text-fuchsia-300" /> Results
            </p>
            <span className="font-mono text-[11px] text-gray-500">
              {doneRows.length}/{rows.length} documents
            </span>
            <span className="flex items-center gap-1 font-mono text-[11px] text-gray-500">
              <Clock size={12} /> {formatMs(elapsed)}
              {running && <span className="ml-1 h-2 w-2 animate-pulse rounded-full bg-fuchsia-400" />}
            </span>

            {tone && live.rate != null && (
              <span className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${tone.ring} ${tone.text}`}>
                <ShieldCheck size={13} /> {live.rate}% verified
              </span>
            )}
            <span className="flex items-center gap-1 text-xs text-emerald-300">
              <BadgeCheck size={13} /> {live.verified}
            </span>
            <span className="flex items-center gap-1 text-xs text-amber-300">
              <CircleAlert size={13} /> {live.check}
            </span>
            <span className="flex items-center gap-1 text-xs text-gray-500">
              <Minus size={13} /> {live.missing}
            </span>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter rows…"
                  className="w-40 rounded-xl border border-white/10 bg-white/[0.03] py-1.5 pl-8 pr-3 text-xs text-white outline-none placeholder:text-gray-600 focus:border-fuchsia-400/40"
                />
              </div>
              <button
                type="button"
                onClick={() => setReviewOnly((v) => !v)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  reviewOnly ? 'border-amber-400/40 bg-amber-500/10 text-amber-200' : 'border-white/10 text-gray-400 hover:text-white'
                }`}
              >
                <CircleAlert size={13} /> Needs review
              </button>
              <button
                type="button"
                onClick={() => exportCsv(false)}
                disabled={doneRows.length === 0}
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
              >
                <Download size={13} /> Excel (CSV)
              </button>
              <button
                type="button"
                onClick={() => exportCsv(true)}
                disabled={doneRows.length === 0}
                title="Adds the verification status and page number of every value"
                className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-xs font-medium text-gray-300 transition hover:text-white disabled:opacity-40"
              >
                <Download size={13} /> With evidence
              </button>
              <button
                type="button"
                onClick={() => void copyJson()}
                disabled={doneRows.length === 0}
                className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-xs font-medium text-gray-300 transition hover:text-white disabled:opacity-40"
              >
                {copied ? <Check size={13} className="text-emerald-300" /> : <Braces size={13} />} {copied ? 'Copied' : 'JSON'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 z-20 min-w-[220px] border-b border-white/[0.06] bg-[#0d0e18] shadow-[10px_0_14px_-10px_rgba(0,0,0,0.9)] border-r border-r-white/[0.06] px-4 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-wider text-gray-500">
                    Document
                  </th>
                  {columns.map((c) => (
                    <th
                      key={c}
                      className="min-w-[180px] max-w-[320px] border-b border-white/[0.06] px-3 py-3 text-left font-mono text-[10px] font-medium uppercase tracking-wider text-fuchsia-200/80"
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.document_id} className="animate-fade-up">
                    <td className="sticky left-0 z-10 border-b border-white/[0.04] bg-[#0d0e18] shadow-[10px_0_14px_-10px_rgba(0,0,0,0.9)] border-r border-r-white/[0.06] px-4 py-3 align-top">
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 shrink-0">
                          {row.state === 'running' ? (
                            <Loader2 size={14} className="animate-spin text-fuchsia-300" />
                          ) : row.state === 'done' ? (
                            <Check size={14} className="text-emerald-300" />
                          ) : row.state === 'error' ? (
                            <AlertCircle size={14} className="text-rose-300" />
                          ) : (
                            <span className="block h-3.5 w-3.5 rounded-full border border-white/15" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-[240px] truncate font-medium text-gray-100" title={row.filename}>
                            {row.filename}
                          </p>
                          <p className="font-mono text-[10px] text-gray-500">
                            {row.state === 'running'
                              ? 'reading & extracting…'
                              : row.state === 'done'
                                ? formatMs(row.ms ?? 0)
                                : row.state === 'error'
                                  ? 'failed'
                                  : 'queued'}
                          </p>
                        </div>
                      </div>
                    </td>

                    {row.state === 'error' ? (
                      <td colSpan={columns.length} className="border-b border-white/[0.04] px-3 py-3 text-xs text-rose-300">
                        {row.error}
                      </td>
                    ) : (
                      columns.map((c) => {
                        if (row.state !== 'done') {
                          return (
                            <td key={c} className="border-b border-white/[0.04] px-3 py-3 align-top">
                              <span
                                className={`block h-3 rounded-full bg-white/[0.05] ${row.state === 'running' ? 'animate-pulse' : ''}`}
                                style={{ width: `${50 + ((c.length * 7) % 40)}%` }}
                              />
                            </td>
                          )
                        }

                        const cell = row.cells[c]
                        const style = STATUS_STYLE[cell?.status ?? 'missing']
                        const Icon = style.icon
                        const target = cell ? lensFor(cell) : null
                        const page = cell?.citation?.page_number

                        return (
                          <td key={c} className="border-b border-white/[0.04] px-1.5 py-1.5 align-top">
                            {cell && cell.status !== 'missing' ? (
                              <button
                                type="button"
                                onClick={() => target && setLensTarget(target)}
                                title={`${style.label}${cell.citation ? `\n\n“${cell.citation.snippet}”` : ''}`}
                                className={`group flex w-full max-w-[320px] items-start gap-2 rounded-xl border border-transparent px-2 py-1.5 text-left transition ${style.cell}`}
                              >
                                <Icon size={14} className={`mt-0.5 shrink-0 ${style.tone}`} />
                                <span className="min-w-0 flex-1">
                                  <span className="line-clamp-3 text-[13px] leading-5 text-gray-100">{cell.value}</span>
                                  {page != null && (
                                    <span className="mt-0.5 block font-mono text-[10px] text-gray-500 group-hover:text-fuchsia-300">
                                      p.{page} · view proof
                                    </span>
                                  )}
                                </span>
                              </button>
                            ) : (
                              <span className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-gray-600" title={style.label}>
                                <Minus size={13} /> not found
                              </span>
                            )}
                          </td>
                        )
                      })
                    )}
                  </tr>
                ))}
                {visibleRows.length === 0 && (
                  <tr>
                    <td colSpan={columns.length + 1} className="px-5 py-8 text-center text-sm text-gray-500">
                      No rows match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.06] px-5 py-3 text-[11px] text-gray-500">
            <span className="flex items-center gap-1.5">
              <BadgeCheck size={13} className="text-emerald-300" /> Verified: the value appears in the cited passage
            </span>
            <span className="flex items-center gap-1.5">
              <CircleAlert size={13} className="text-amber-300" /> Needs review: click to compare with the source
            </span>
            <span className="flex items-center gap-1.5">
              <Minus size={13} /> Not found in the document
            </span>
            <span className="ml-auto">Values are not stored on the server: export them to keep them.</span>
          </div>
        </section>
      )}

      <SourceLens target={lensTarget} onClose={() => setLensTarget(null)} />
    </div>
  )
}
