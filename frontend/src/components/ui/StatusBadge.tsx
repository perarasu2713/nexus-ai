import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'

const STYLES: Record<string, { label: string; className: string }> = {
  completed: {
    label: 'Ready',
    className: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
  },
  processing: {
    label: 'Processing',
    className: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
  },
  uploaded: {
    label: 'Queued',
    className: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
  },
  failed: {
    label: 'Failed',
    className: 'border-red-400/20 bg-red-400/10 text-red-300',
  },
}

export default function StatusBadge({ status }: { status: string }) {
  const style = STYLES[status] ?? {
    label: status,
    className: 'border-white/10 bg-white/5 text-gray-300',
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${style.className}`}
    >
      {status === 'completed' && <CheckCircle2 size={12} />}
      {(status === 'processing' || status === 'uploaded') && (
        <Loader2 size={12} className="animate-spin" />
      )}
      {status === 'failed' && <AlertCircle size={12} />}
      {style.label}
    </span>
  )
}
