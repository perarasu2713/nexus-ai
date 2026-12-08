import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  GraduationCap,
  Leaf,
  Loader2,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Target,
  Trophy,
  UploadCloud,
  XCircle,
  Zap,
} from 'lucide-react'

import SourceLens, { type LensTarget } from '../components/viewer/SourceLens'
import { getDocuments, type DocumentItem } from '../services/documentService'
import {
  generateQuiz,
  type Quiz,
  type QuizDifficulty,
  type QuizQuestion,
} from '../services/quizService'
import { getErrorMessage } from '../utils/apiError'
import { formatBytes } from '../utils/format'

interface QuizPageProps {
  workspaceId: string
  /** Pre-select this document (from the Documents page "Quiz" button). */
  initialDocumentId: string | null
  onGoToDocuments: () => void
}

type Phase = 'setup' | 'loading' | 'playing' | 'results'

const COUNTS = [5, 8, 10]
const LETTERS = ['A', 'B', 'C', 'D']

const DIFFICULTIES: {
  value: QuizDifficulty
  label: string
  hint: string
  icon: typeof Leaf
  tone: string
}[] = [
  { value: 'easy', label: 'Easy', hint: 'Key facts', icon: Leaf, tone: 'text-emerald-300' },
  { value: 'medium', label: 'Medium', hint: 'Understanding', icon: Zap, tone: 'text-amber-300' },
  { value: 'hard', label: 'Hard', hint: 'Deep reasoning', icon: Flame, tone: 'text-rose-300' },
]

const LOADING_STEPS = [
  'Reading the document…',
  'Finding the key ideas…',
  'Writing questions…',
  'Crafting tricky options…',
  'Double-checking answers…',
]

function shuffle<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function formatDuration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return m ? `${m}m ${s}s` : `${s}s`
}

export default function QuizPage({ workspaceId, initialDocumentId, onGoToDocuments }: QuizPageProps) {
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [docsLoading, setDocsLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(initialDocumentId)
  const [count, setCount] = useState(5)
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('medium')

  const [phase, setPhase] = useState<Phase>('setup')
  const [error, setError] = useState('')
  const [loadingStep, setLoadingStep] = useState(0)

  const [quiz, setQuiz] = useState<Quiz | null>(null)
  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [current, setCurrent] = useState(0)
  const [answers, setAnswers] = useState<(number | null)[]>([])
  const [startedAt, setStartedAt] = useState(0)
  const [finishedAt, setFinishedAt] = useState(0)
  const [lensTarget, setLensTarget] = useState<LensTarget | null>(null)

  const nextRef = useRef<HTMLButtonElement>(null)

  // ---------- documents ----------

  useEffect(() => {
    let cancelled = false
    getDocuments(workspaceId)
      .then((response) => {
        if (cancelled) return
        const ready = response.data.filter((d) => d.status === 'completed')
        setDocuments(ready)
        setSelectedId((id) => (id && ready.some((d) => d.document_id === id) ? id : ready[0]?.document_id ?? null))
      })
      .catch((err) => !cancelled && setError(getErrorMessage(err, 'Could not load documents.')))
      .finally(() => !cancelled && setDocsLoading(false))
    return () => {
      cancelled = true
    }
  }, [workspaceId])

  useEffect(() => {
    if (initialDocumentId) setSelectedId(initialDocumentId)
  }, [initialDocumentId])

  // Rotate the loading messages.
  useEffect(() => {
    if (phase !== 'loading') return
    setLoadingStep(0)
    const timer = window.setInterval(
      () => setLoadingStep((step) => Math.min(step + 1, LOADING_STEPS.length - 1)),
      6000
    )
    return () => window.clearInterval(timer)
  }, [phase])

  const selectedDocument = documents.find((d) => d.document_id === selectedId) ?? null

  // ---------- quiz flow ----------

  const start = async () => {
    if (!selectedDocument) return
    setError('')
    setPhase('loading')
    try {
      const result = await generateQuiz(selectedDocument.document_id, count, difficulty)
      setQuiz(result)
      beginRound(result.questions)
    } catch (err) {
      setError(getErrorMessage(err, 'Could not generate the quiz.'))
      setPhase('setup')
    }
  }

  const beginRound = (list: QuizQuestion[]) => {
    setQuestions(list)
    setAnswers(list.map(() => null))
    setCurrent(0)
    setStartedAt(Date.now())
    setFinishedAt(0)
    setPhase('playing')
  }

  const question = questions[current]
  const chosen = answers[current] ?? null
  const answered = chosen !== null
  const score = answers.filter((a, i) => a !== null && a === questions[i]?.answer_index).length
  const isLast = current === questions.length - 1

  const choose = useCallback(
    (index: number) => {
      if (phase !== 'playing' || answered) return
      setAnswers((list) => list.map((a, i) => (i === current ? index : a)))
      window.setTimeout(() => nextRef.current?.focus(), 50)
    },
    [phase, answered, current]
  )

  const next = useCallback(() => {
    if (!answered) return
    if (isLast) {
      setFinishedAt(Date.now())
      setPhase('results')
    } else {
      setCurrent((c) => c + 1)
    }
  }, [answered, isLast])

  // Keyboard: 1-4 or A-D to answer, Enter for next.
  useEffect(() => {
    if (phase !== 'playing' || lensTarget) return
    const handleKey = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase()
      const index = ['1', '2', '3', '4'].indexOf(key) >= 0 ? Number(key) - 1 : LETTERS.indexOf(key)
      if (index >= 0 && !answered) {
        event.preventDefault()
        choose(index)
      } else if (event.key === 'Enter' && answered) {
        event.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [phase, answered, choose, next, lensTarget])

  const openSource = (q: QuizQuestion) => {
    if (!quiz) return
    setLensTarget({
      documentId: quiz.document_id,
      filename: quiz.filename,
      fileType: quiz.file_type,
      chunkId: q.source.chunk_id,
      pageNumber: q.source.page_number,
    })
  }

  const percent = questions.length ? Math.round((score / questions.length) * 100) : 0

  const verdict = useMemo(() => {
    if (percent >= 90) return { title: 'Outstanding!', note: 'You have mastered this document.', icon: Trophy, tone: 'text-amber-300' }
    if (percent >= 70) return { title: 'Great work!', note: 'You know this material well.', icon: Sparkles, tone: 'text-violet-300' }
    if (percent >= 50) return { title: 'Good effort', note: 'Review the misses below and try again.', icon: Target, tone: 'text-cyan-300' }
    return { title: 'Keep learning', note: 'Open the sources below, then retry. You will get there.', icon: Brain, tone: 'text-rose-300' }
  }, [percent])

  // ---------- render ----------

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-8 sm:px-8 lg:py-10">
      {phase === 'setup' && (
        <>
          <section className="animate-fade-up relative overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-br from-fuchsia-600/15 via-violet-600/10 to-transparent p-7 sm:p-9">
            <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-fuchsia-600/20 blur-[90px]" />
            <div className="relative flex flex-wrap items-center gap-5">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 to-violet-600 shadow-xl shadow-fuchsia-900/40">
                <GraduationCap size={28} className="text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-fuchsia-300">Quiz Lab</p>
                <h1 className="mt-1 text-3xl font-bold text-white">
                  Turn any document into an <span className="text-gradient">interactive quiz</span>
                </h1>
                <p className="mt-2 text-sm text-gray-400">
                  The AI reads your document, writes questions and checks your answers, and every
                  question links back to the exact source passage.
                </p>
              </div>
            </div>
          </section>

          {error && (
            <div role="alert" className="mt-6 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}

          {/* 1. Document */}
          <h2 className="mt-8 flex items-center gap-2 text-sm font-semibold text-white">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-500/20 font-mono text-xs text-violet-200">1</span>
            Choose a document
          </h2>

          {docsLoading ? (
            <div className="flex items-center gap-2 py-10 text-sm text-gray-500">
              <Loader2 size={16} className="animate-spin" /> Loading documents…
            </div>
          ) : documents.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center">
              <UploadCloud size={28} className="mx-auto text-gray-600" />
              <p className="mt-3 text-sm text-gray-400">No ready documents in this workspace yet.</p>
              <button
                type="button"
                onClick={onGoToDocuments}
                className="mt-4 rounded-xl border border-white/10 px-4 py-2 text-sm text-gray-200 hover:bg-white/[0.06]"
              >
                Go to Documents
              </button>
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {documents.map((doc) => {
                const active = doc.document_id === selectedId
                return (
                  <button
                    key={doc.document_id}
                    type="button"
                    onClick={() => setSelectedId(doc.document_id)}
                    className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${
                      active
                        ? 'glow-ring border-violet-400/50 bg-violet-500/10'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-[10px] font-bold uppercase ring-1 ${
                        doc.file_type === 'pdf'
                          ? 'bg-red-500/10 text-red-300 ring-red-400/20'
                          : 'bg-blue-500/10 text-blue-300 ring-blue-400/20'
                      }`}
                    >
                      {doc.file_type}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{doc.filename}</p>
                      <p className="text-xs text-gray-500">
                        {formatBytes(doc.file_size)} · {doc.chunk_count} {doc.chunk_count === 1 ? 'chunk' : 'chunks'}
                      </p>
                    </div>
                    {active && <CheckCircle2 size={18} className="shrink-0 text-violet-300" />}
                  </button>
                )
              })}
            </div>
          )}

          {/* 2. Settings */}
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-500/20 font-mono text-xs text-violet-200">2</span>
                Number of questions
              </h2>
              <div className="glass mt-4 grid grid-cols-3 gap-1 rounded-2xl p-1">
                {COUNTS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCount(n)}
                    className={`rounded-xl py-3 text-sm font-semibold transition ${
                      count === n ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-lg shadow-violet-900/40' : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-500/20 font-mono text-xs text-violet-200">3</span>
                Difficulty
              </h2>
              <div className="glass mt-4 grid grid-cols-3 gap-1 rounded-2xl p-1">
                {DIFFICULTIES.map(({ value, label, hint, icon: Icon, tone }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setDifficulty(value)}
                    className={`flex flex-col items-center gap-0.5 rounded-xl py-2 transition ${
                      difficulty === value ? 'bg-white/[0.08] ring-1 ring-white/15' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className={`flex items-center gap-1.5 text-sm font-semibold ${difficulty === value ? 'text-white' : 'text-gray-400'}`}>
                      <Icon size={14} className={tone} /> {label}
                    </span>
                    <span className="text-[10px] text-gray-500">{hint}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void start()}
            disabled={!selectedDocument}
            className="group mt-8 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-violet-600 to-blue-600 py-4 text-base font-semibold text-white shadow-xl shadow-violet-900/40 transition hover:brightness-110 disabled:opacity-40"
          >
            <Sparkles size={19} />
            Generate my quiz
            <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
          </button>
          <p className="mt-2 text-center text-xs text-gray-600">Runs on your local AI model and usually takes 30–90 seconds.</p>
        </>
      )}

      {phase === 'loading' && (
        <div className="animate-fade-up flex min-h-[60vh] flex-col items-center justify-center text-center">
          <div className="relative">
            <div className="absolute inset-0 animate-ping rounded-full bg-fuchsia-500/20" />
            <div className="absolute -inset-6 rounded-full bg-violet-600/20 blur-2xl" />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-600 shadow-2xl shadow-fuchsia-900/50">
              <Brain size={36} className="text-white" />
            </div>
          </div>
          <p className="shimmer-text mt-10 text-lg font-semibold">{LOADING_STEPS[loadingStep]}</p>
          <p className="mt-2 text-sm text-gray-500">
            Building {count} {difficulty} questions from{' '}
            <span className="text-gray-300">{selectedDocument?.filename}</span>
          </p>
          <div className="mt-6 flex gap-1.5">
            {LOADING_STEPS.map((_, i) => (
              <span key={i} className={`h-1.5 w-8 rounded-full transition-all duration-700 ${i <= loadingStep ? 'bg-gradient-to-r from-fuchsia-500 to-violet-500' : 'bg-white/10'}`} />
            ))}
          </div>
        </div>
      )}

      {phase === 'playing' && question && (
        <div className="animate-fade-up">
          {/* Top bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 text-sm text-gray-400">
              <FileText size={15} className="shrink-0 text-violet-300" />
              <span className="truncate">{quiz?.filename}</span>
              <span className="rounded-full border border-white/10 px-2 py-0.5 text-[11px] capitalize text-gray-300">{quiz?.difficulty}</span>
            </div>
            <div className="flex items-center gap-4 font-mono text-xs text-gray-400">
              <span>
                Question <span className="text-white">{current + 1}</span> / {questions.length}
              </span>
              <span className="flex items-center gap-1 text-emerald-300">
                <CheckCircle2 size={13} /> {score}
              </span>
            </div>
          </div>

          {/* Progress segments */}
          <div className="mt-4 flex gap-1.5">
            {questions.map((q, i) => {
              const a = answers[i]
              const color =
                a === null || a === undefined
                  ? i === current
                    ? 'bg-violet-400/70'
                    : 'bg-white/10'
                  : a === q.answer_index
                    ? 'bg-emerald-400'
                    : 'bg-rose-400'
              return <span key={q.id} className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${color}`} />
            })}
          </div>

          {/* Question card */}
          <div key={question.id} className="animate-fade-up glass mt-6 rounded-3xl p-6 sm:p-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-fuchsia-300">Question {current + 1}</p>
            <h2 className="mt-3 text-xl font-semibold leading-snug text-white sm:text-2xl">{question.question}</h2>

            <div className="mt-6 grid gap-3">
              {question.options.map((option, i) => {
                const isCorrect = i === question.answer_index
                const isChosen = i === chosen
                let style = 'border-white/[0.08] bg-white/[0.02] hover:border-violet-400/40 hover:bg-violet-500/[0.07]'
                if (answered) {
                  if (isCorrect) style = 'border-emerald-400/60 bg-emerald-500/10 shadow-[0_0_30px_-8px_rgb(52_211_153/0.6)]'
                  else if (isChosen) style = 'border-rose-400/60 bg-rose-500/10'
                  else style = 'border-white/[0.05] bg-white/[0.01] opacity-50'
                }

                return (
                  <button
                    key={i}
                    type="button"
                    disabled={answered}
                    onClick={() => choose(i)}
                    className={`flex items-center gap-4 rounded-2xl border px-4 py-3.5 text-left transition disabled:cursor-default ${style}`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-semibold ${
                        answered && isCorrect
                          ? 'bg-emerald-500 text-white'
                          : answered && isChosen
                            ? 'bg-rose-500 text-white'
                            : 'bg-white/[0.06] text-gray-300'
                      }`}
                    >
                      {LETTERS[i]}
                    </span>
                    <span className="flex-1 text-[15px] text-gray-100">{option}</span>
                    {answered && isCorrect && <CheckCircle2 size={20} className="shrink-0 text-emerald-400" />}
                    {answered && isChosen && !isCorrect && <XCircle size={20} className="shrink-0 text-rose-400" />}
                  </button>
                )
              })}
            </div>

            {answered && (
              <div
                className={`animate-fade-up mt-6 rounded-2xl border p-4 ${
                  chosen === question.answer_index ? 'border-emerald-400/20 bg-emerald-500/[0.06]' : 'border-rose-400/20 bg-rose-500/[0.06]'
                }`}
              >
                <p className={`flex items-center gap-2 text-sm font-semibold ${chosen === question.answer_index ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {chosen === question.answer_index ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                  {chosen === question.answer_index ? 'Correct!' : `Not quite: the answer is ${LETTERS[question.answer_index]}`}
                </p>
                {question.explanation && <p className="mt-2 text-sm leading-6 text-gray-300">{question.explanation}</p>}
                <button
                  type="button"
                  onClick={() => openSource(question)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-violet-400/30 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/20"
                >
                  <ScanSearch size={13} /> View in source
                  {question.source.page_number != null && <span className="text-violet-300/70">· page {question.source.page_number}</span>}
                </button>
              </div>
            )}

            <div className="mt-6 flex items-center justify-between">
              <p className="hidden font-mono text-[11px] text-gray-600 sm:block">Press 1–4 or A–D to answer · Enter for next</p>
              <button
                ref={nextRef}
                type="button"
                onClick={next}
                disabled={!answered}
                className="ml-auto flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-900/40 transition hover:brightness-110 disabled:opacity-30 disabled:shadow-none"
              >
                {isLast ? 'See results' : 'Next question'} <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === 'results' && (
        <div className="animate-fade-up">
          <section className="glass relative overflow-hidden rounded-3xl p-8 text-center">
            <div className="pointer-events-none absolute left-1/2 top-0 h-60 w-60 -translate-x-1/2 rounded-full bg-violet-600/20 blur-[90px]" />
            <div className="relative mx-auto h-44 w-44">
              <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                <defs>
                  <linearGradient id="quiz-ring" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#e879f9" />
                    <stop offset="50%" stopColor="#8b5cf6" />
                    <stop offset="100%" stopColor="#22d3ee" />
                  </linearGradient>
                </defs>
                <circle cx="60" cy="60" r="52" fill="none" stroke="rgb(255 255 255 / 0.07)" strokeWidth="10" />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="url(#quiz-ring)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 52}
                  strokeDashoffset={2 * Math.PI * 52 * (1 - percent / 100)}
                  className="quiz-ring"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-4xl font-bold text-white">{percent}%</span>
                <span className="font-mono text-xs text-gray-400">
                  {score} / {questions.length}
                </span>
              </div>
            </div>

            <h2 className={`relative mt-5 flex items-center justify-center gap-2 text-2xl font-bold ${verdict.tone}`}>
              <verdict.icon size={24} /> {verdict.title}
            </h2>
            <p className="relative mt-1 text-sm text-gray-400">{verdict.note}</p>

            <div className="relative mx-auto mt-6 grid max-w-md grid-cols-3 gap-3">
              {[
                { label: 'Correct', value: score, icon: CheckCircle2, tone: 'text-emerald-300' },
                { label: 'Missed', value: questions.length - score, icon: XCircle, tone: 'text-rose-300' },
                { label: 'Time', value: formatDuration(finishedAt - startedAt), icon: Clock, tone: 'text-cyan-300' },
              ].map(({ label, value, icon: Icon, tone }) => (
                <div key={label} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] py-3">
                  <Icon size={16} className={`mx-auto ${tone}`} />
                  <p className="mt-1 text-lg font-bold text-white">{value}</p>
                  <p className="text-[11px] text-gray-500">{label}</p>
                </div>
              ))}
            </div>

            <div className="relative mt-7 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => beginRound(shuffle(questions))}
                className="flex items-center gap-2 rounded-xl border border-white/10 px-5 py-2.5 text-sm text-gray-200 transition hover:bg-white/[0.06]"
              >
                <RotateCcw size={15} /> Retry this quiz
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhase('setup')
                  setQuiz(null)
                }}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-900/40 transition hover:brightness-110"
              >
                <Sparkles size={15} /> New quiz
              </button>
            </div>
          </section>

          <h3 className="mt-8 text-sm font-semibold text-white">Review your answers</h3>
          <ul className="mt-3 space-y-3">
            {questions.map((q, i) => {
              const a = answers[i]
              const right = a === q.answer_index
              return (
                <li key={q.id} className={`glass rounded-2xl border-l-2 p-5 ${right ? 'border-l-emerald-400' : 'border-l-rose-400'}`}>
                  <p className="flex items-start gap-2 text-sm font-medium text-white">
                    {right ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-400" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-rose-400" />}
                    {q.question}
                  </p>
                  <div className="mt-2 space-y-1 pl-6 text-sm">
                    {!right && a !== null && a !== undefined && (
                      <p className="text-rose-300/90">
                        Your answer: {LETTERS[a]}. {q.options[a]}
                      </p>
                    )}
                    <p className="text-emerald-300/90">
                      Correct: {LETTERS[q.answer_index]}. {q.options[q.answer_index]}
                    </p>
                    {q.explanation && <p className="text-gray-400">{q.explanation}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => openSource(q)}
                    className="ml-6 mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 transition hover:text-violet-200"
                  >
                    <ScanSearch size={13} /> View in source
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <SourceLens target={lensTarget} onClose={() => setLensTarget(null)} />
    </div>
  )
}
