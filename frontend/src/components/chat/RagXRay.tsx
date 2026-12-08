import { useState } from 'react'
import {
  Activity,
  Check,
  ChevronDown,
  Cpu,
  ListOrdered,
  Loader2,
  Minus,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react'

import type { RagTrace, StageKey, TraceStage } from '../../services/conversationService'

interface RagXRayProps {
  trace: RagTrace
  /** True while the answer is still being produced. */
  live: boolean
}

const STAGE_ICON: Record<StageKey, typeof Search> = {
  expand: Sparkles,
  retrieve: Search,
  rerank: ListOrdered,
  generate: Cpu,
  verify: ShieldCheck,
}

const PLANNED: Record<RagTrace['mode'], { key: StageKey; label: string }[]> = {
  deep: [
    { key: 'expand', label: 'Query expansion' },
    { key: 'retrieve', label: 'Hybrid search + rank fusion' },
    { key: 'rerank', label: 'Cross-encoder re-ranking' },
    { key: 'generate', label: 'Answer generation' },
    { key: 'verify', label: 'Grounding check' },
  ],
  standard: [
    { key: 'retrieve', label: 'Hybrid search' },
    { key: 'generate', label: 'Answer generation' },
    { key: 'verify', label: 'Grounding check' },
  ],
}

const SHORT_LABEL: Record<StageKey, string> = {
  expand: 'Expand',
  retrieve: 'Retrieve',
  rerank: 'Re-rank',
  generate: 'Generate',
  verify: 'Verify',
}

function formatMs(ms: number | null | undefined): string {
  if (ms == null) return ''
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function confidenceTone(confidence: number) {
  if (confidence >= 80) return { text: 'text-emerald-300', bg: 'bg-emerald-400', ring: 'border-emerald-400/30 bg-emerald-500/10' }
  if (confidence >= 60) return { text: 'text-amber-300', bg: 'bg-amber-400', ring: 'border-amber-400/30 bg-amber-500/10' }
  return { text: 'text-rose-300', bg: 'bg-rose-400', ring: 'border-rose-400/30 bg-rose-500/10' }
}

function Bar({ value, color, title }: { value: number; color: string; title: string }) {
  const width = Math.max(0, Math.min(1, value)) * 100
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]" title={title}>
      <div className={`h-full rounded-full ${color} transition-all duration-700`} style={{ width: `${width}%` }} />
    </div>
  )
}

export default function RagXRay({ trace, live }: RagXRayProps) {
  const [open, setOpen] = useState(false)
  const expanded = open || live

  const stages: (TraceStage | { key: StageKey; label: string; status: 'pending'; ms: null; detail: Record<string, unknown> })[] =
    PLANNED[trace.mode].map(
      (planned) =>
        trace.stages.find((s) => s.key === planned.key) ?? { ...planned, status: 'pending' as const, ms: null, detail: {} }
    )

  const running = trace.stages.find((s) => s.status === 'running')
  const stage = (key: StageKey) => trace.stages.find((s) => s.key === key)

  const expandDetail = stage('expand')?.detail
  const retrieveDetail = stage('retrieve')?.detail
  const rerankDetail = stage('rerank')?.detail
  const generateDetail = stage('generate')?.detail

  const queries = Array.isArray(expandDetail?.queries) ? (expandDetail?.queries as string[]) : []
  const candidates = num(retrieveDetail?.candidates)
  const kept = num(rerankDetail?.kept) ?? trace.chunks?.length ?? null
  const tokensPerSec = num(generateDetail?.tokens_per_sec)
  const firstToken = num(generateDetail?.first_token_ms)
  const confidence = trace.grounding?.confidence
  const tone = confidence != null ? confidenceTone(confidence) : null

  return (
    <div
      className={`mb-3 overflow-hidden rounded-2xl border transition ${
        live ? 'border-violet-400/30 bg-violet-500/[0.05] shadow-[0_0_30px_-12px_rgb(139_92_246/0.8)]' : 'border-white/[0.07] bg-white/[0.02]'
      }`}
    >
      {/* Summary bar */}
      <button
        type="button"
        onClick={() => !live && setOpen((v) => !v)}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 text-left"
      >
        <span className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-300">
          <Activity size={13} /> RAG X-Ray
        </span>

        <span
          className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
            trace.mode === 'deep' ? 'bg-gradient-to-r from-fuchsia-500/30 to-violet-500/30 text-fuchsia-100' : 'bg-white/[0.06] text-gray-300'
          }`}
        >
          {trace.mode === 'deep' ? <Zap size={10} /> : null}
          {trace.mode === 'deep' ? 'DEEP' : 'STANDARD'}
        </span>

        {live && running ? (
          <span className="shimmer-text flex items-center gap-1.5 text-xs font-medium">
            <Loader2 size={12} className="animate-spin text-violet-300" /> {running.label}…
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-gray-500">
            {trace.mode === 'deep' && <span>{1 + queries.length} queries</span>}
            {candidates != null && kept != null && (
              <span>
                {candidates} → {kept} passages
              </span>
            )}
            {tokensPerSec != null && <span>{tokensPerSec} tok/s</span>}
            {trace.total_ms != null && <span>{formatMs(trace.total_ms)}</span>}
          </span>
        )}

        {confidence != null && tone && (
          <span className={`ml-auto flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone.ring} ${tone.text}`}>
            <ShieldCheck size={12} /> {confidence}% grounded
          </span>
        )}

        {!live && (
          <ChevronDown size={15} className={`text-gray-500 transition ${confidence == null ? 'ml-auto' : ''} ${expanded ? 'rotate-180' : ''}`} />
        )}
      </button>

      {expanded && (
        <div className="border-t border-white/[0.06] px-3.5 pb-4 pt-3">
          {/* Pipeline */}
          <ol className="flex items-start">
            {stages.map((s, i) => {
              const Icon = STAGE_ICON[s.key]
              const status = s.status
              const node =
                status === 'running'
                  ? 'animate-pulse-glow border-violet-400 bg-violet-500/30 text-white'
                  : status === 'done'
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : status === 'skipped'
                      ? 'border-white/10 bg-white/[0.03] text-gray-600'
                      : 'border-white/10 bg-white/[0.02] text-gray-600'
              const line = status === 'done' || status === 'skipped' ? 'from-emerald-400/60 to-violet-400/40' : 'from-white/10 to-white/10'

              return (
                <li key={s.key} className="relative flex flex-1 flex-col items-center text-center">
                  {i < stages.length - 1 && (
                    <span className={`absolute left-1/2 top-4 h-px w-full bg-gradient-to-r ${line}`} />
                  )}
                  <span className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border ${node}`}>
                    {status === 'running' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : status === 'done' ? (
                      <Icon size={14} />
                    ) : status === 'skipped' ? (
                      <Minus size={14} />
                    ) : (
                      <Icon size={14} />
                    )}
                  </span>
                  <span className={`mt-1.5 text-[11px] font-medium ${status === 'pending' ? 'text-gray-600' : 'text-gray-300'}`}>
                    {SHORT_LABEL[s.key]}
                  </span>
                  <span className="font-mono text-[10px] text-gray-500">
                    {status === 'skipped' ? 'skipped' : formatMs(s.ms)}
                  </span>
                </li>
              )
            })}
          </ol>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {/* Expanded queries */}
            {trace.mode === 'deep' && (
              <section className="rounded-xl border border-white/[0.05] bg-black/20 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-fuchsia-300">
                  <Sparkles size={12} /> Search queries
                </p>
                {queries.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {queries.map((q) => (
                      <li key={q} className="flex gap-1.5 text-xs text-gray-300">
                        <span className="text-fuchsia-400">›</span> {q}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-gray-500">{stage('expand') ? 'Original query only.' : 'Waiting…'}</p>
                )}
                {retrieveDetail && (
                  <p className="mt-2 font-mono text-[10px] text-gray-500">
                    {num(retrieveDetail.hits)} raw hits fused with Reciprocal Rank Fusion
                  </p>
                )}
              </section>
            )}

            {/* Generation */}
            {generateDetail && (
              <section className="rounded-xl border border-white/[0.05] bg-black/20 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                  <Cpu size={12} /> Generation
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  {[
                    { label: 'first token', value: firstToken != null ? formatMs(firstToken) : '…' },
                    { label: 'tokens', value: num(generateDetail.tokens) ?? '…' },
                    { label: 'tok/s', value: tokensPerSec ?? '…' },
                  ].map((m) => (
                    <div key={m.label} className="rounded-lg bg-white/[0.03] py-1.5">
                      <p className="font-mono text-sm font-semibold text-white">{m.value}</p>
                      <p className="text-[10px] text-gray-500">{m.label}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 font-mono text-[10px] text-gray-500">{String(generateDetail.model ?? '')} · local</p>
              </section>
            )}

            {/* Passage scores */}
            {trace.chunks && trace.chunks.length > 0 && (
              <section className="rounded-xl border border-white/[0.05] bg-black/20 p-3 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                    <Search size={12} /> Passages used
                  </p>
                  <p className="flex items-center gap-3 font-mono text-[10px] text-gray-500">
                    <span className="flex items-center gap-1"><span className="h-1.5 w-3 rounded-full bg-violet-400" /> semantic</span>
                    <span className="flex items-center gap-1"><span className="h-1.5 w-3 rounded-full bg-cyan-400" /> keyword</span>
                    {trace.mode === 'deep' && (
                      <span className="flex items-center gap-1"><span className="h-1.5 w-3 rounded-full bg-fuchsia-400" /> re-rank</span>
                    )}
                  </p>
                </div>
                <ul className="mt-2.5 space-y-2.5">
                  {trace.chunks.map((c) => (
                    <li key={c.index} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1">
                      <span className="row-span-2 flex h-6 min-w-6 items-center justify-center rounded-md bg-violet-500/20 px-1 font-mono text-[10px] text-violet-200">
                        {c.index}
                      </span>
                      <p className="truncate text-xs text-gray-300">
                        {c.filename}
                        {c.page != null && <span className="text-gray-500"> · p.{c.page}</span>}
                        {c.queries != null && c.queries > 1 && (
                          <span className="ml-1.5 text-fuchsia-300/80">matched {c.queries} queries</span>
                        )}
                      </p>
                      <div className={`grid gap-1.5 ${trace.mode === 'deep' ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        <Bar value={c.vector} color="bg-violet-400" title={`semantic ${c.vector.toFixed(2)}`} />
                        <Bar value={Math.min(1, c.keyword * 4)} color="bg-cyan-400" title={`keyword ${c.keyword.toFixed(3)}`} />
                        {trace.mode === 'deep' && (
                          <Bar value={c.rerank ?? 0} color="bg-fuchsia-400" title={c.rerank != null ? `re-rank ${c.rerank.toFixed(2)}` : 'not re-ranked'} />
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Grounding */}
            {trace.grounding && tone && (
              <section className="rounded-xl border border-white/[0.05] bg-black/20 p-3 md:col-span-2">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                    <ShieldCheck size={12} /> Grounding check
                  </p>
                  <span className={`font-mono text-xs font-semibold ${tone.text}`}>{trace.grounding.confidence}% supported by sources</span>
                </div>
                <div className="mt-2">
                  <Bar value={trace.grounding.confidence / 100} color={tone.bg} title="confidence" />
                </div>
                <ul className="mt-3 space-y-1.5">
                  {trace.grounding.sentences.map((s, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs leading-5">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          s.level === 'strong' ? 'bg-emerald-400' : s.level === 'partial' ? 'bg-amber-400' : 'bg-rose-400'
                        }`}
                      />
                      <span className={s.level === 'weak' ? 'text-rose-200/90' : 'text-gray-300'}>{s.text}</span>
                      <span className="ml-auto shrink-0 font-mono text-[10px] text-gray-500">
                        [{s.source}] {Math.round(s.support * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
                {trace.grounding.weak > 0 && (
                  <p className="mt-2.5 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                    {trace.grounding.weak} sentence{trace.grounding.weak === 1 ? ' is' : 's are'} weakly supported. Verify with Source Lens before relying on {trace.grounding.weak === 1 ? 'it' : 'them'}.
                  </p>
                )}
              </section>
            )}

            {!live && trace.mode === 'standard' && (
              <p className="flex items-center gap-1.5 text-[11px] text-gray-500 md:col-span-2">
                <Check size={12} className="text-violet-300" /> Turn on <span className="text-fuchsia-300">⚡ Deep RAG</span> for query expansion and cross-encoder re-ranking.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
