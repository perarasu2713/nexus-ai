import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import type { Citation } from '../../services/conversationService'

interface MarkdownContentProps {
  content: string
  citations?: Citation[]
  streaming?: boolean
  /** Called with the citation number when a [n] badge is clicked. */
  onCite?: (index: number) => void
}

const CITE_PREFIX = '#cite-'

/**
 * Make model bullets render as real Markdown lists: "•", "●", "▪", "◦" or "–"
 * at the start of a line (or several "•" items crammed into one line) become
 * "- " list items, and a list that starts right after a sentence gets the
 * blank line Markdown expects.
 */
function normalizeBullets(content: string): string {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  for (const raw of lines) {
    let line = raw
    if (/\S\s+[•●▪◦]\s+\S/.test(line)) {
      // "Intro: • a • b" -> separate items
      const [first, ...rest] = line.split(/\s+[•●▪◦]\s+/)
      out.push(first.replace(/^\s*[•●▪◦–]\s+/, '- '))
      if (!/^\s*[•●▪◦–-]\s+/.test(first)) out.push('')
      rest.forEach((item) => out.push(`- ${item.trim()}`))
      continue
    }
    line = line.replace(/^(\s*)[•●▪◦–]\s+/, '$1- ')
    const isItem = /^\s*(?:[-*+]|\d+[.)])\s+/.test(line)
    const prev = out.length ? out[out.length - 1] : ''
    const prevIsText = prev.trim() !== '' && !/^\s*(?:[-*+]|\d+[.)])\s+/.test(prev) && !/^\s*[#|>]/.test(prev)
    if (isItem && prevIsText) out.push('')
    out.push(line)
  }
  return out.join('\n')
}

/** Turn "[2]" into a link the renderer shows as a citation badge. */
function linkCitations(content: string, count: number): string {
  if (count === 0) return content
  // "[4, 5, 6]" or "[4,5]" -> "[4][5][6]"
  const expanded = content.replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})+)\](?!\()/g, (_m, list: string) =>
    list
      .split(',')
      .map((n) => `[${n.trim()}]`)
      .join('')
  )
  return expanded.replace(/\[(\d{1,2})\](?!\()/g, (match, n: string) =>
    Number(n) >= 1 && Number(n) <= count ? `[${n}](${CITE_PREFIX}${n})` : match
  )
}

export default function MarkdownContent({
  content,
  citations = [],
  streaming = false,
  onCite,
}: MarkdownContentProps) {
  return (
    <div className={`prose-nexus ${streaming ? 'stream-cursor' : ''}`}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith(CITE_PREFIX)) {
              const index = Number(href.slice(CITE_PREFIX.length))
              const source = citations.find((c) => c.index === index)
              const label = source
                ? `${source.filename}${source.page_number != null ? `, page ${source.page_number}` : ''}`
                : `Source ${index}`

              const badge =
                'mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md border border-violet-400/30 bg-violet-500/15 px-1 align-[2px] font-mono text-[10px] font-medium text-violet-200 transition hover:bg-violet-500/30'

              return onCite && source ? (
                <button
                  type="button"
                  title={`${label} · click to view in Source Lens`}
                  onClick={() => onCite(index)}
                  className={`${badge} cursor-pointer hover:border-violet-300/60 hover:shadow-[0_0_12px_rgb(139_92_246/0.6)]`}
                >
                  {children}
                </button>
              ) : (
                <span title={label} className={`${badge} cursor-help`}>
                  {children}
                </span>
              )
            }

            return (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            )
          },
        }}
      >
        {linkCitations(normalizeBullets(content), citations.length)}
      </Markdown>
    </div>
  )
}
