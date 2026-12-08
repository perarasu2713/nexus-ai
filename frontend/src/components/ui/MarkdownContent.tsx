import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import type { Citation } from '../../services/conversationService'

interface MarkdownContentProps {
  content: string
  citations?: Citation[]
  streaming?: boolean
}

const CITE_PREFIX = '#cite-'

/** Turn "[2]" into a link the renderer shows as a citation badge. */
function linkCitations(content: string, count: number): string {
  if (count === 0) return content
  return content.replace(/\[(\d{1,2})\](?!\()/g, (match, n: string) =>
    Number(n) >= 1 && Number(n) <= count ? `[${n}](${CITE_PREFIX}${n})` : match
  )
}

export default function MarkdownContent({
  content,
  citations = [],
  streaming = false,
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

              return (
                <span
                  title={label}
                  className="mx-0.5 inline-flex h-[18px] min-w-[18px] cursor-help items-center justify-center rounded-md border border-violet-400/30 bg-violet-500/15 px-1 align-[2px] font-mono text-[10px] font-medium text-violet-200 transition hover:bg-violet-500/30"
                >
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
        {linkCitations(content, citations.length)}
      </Markdown>
    </div>
  )
}
