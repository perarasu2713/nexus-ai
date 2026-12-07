
import { Bot, User, FileText } from 'lucide-react'
import type { ChatSource } from '../../services/chatService'

interface ChatMessageProps {
  role: 'user' | 'assistant'
  content: string
  sources?: ChatSource[]
}

export default function ChatMessage({
  role,
  content,
  sources = [],
}: ChatMessageProps) {
  const isAssistant = role === 'assistant'

  return (
    <div className={`flex gap-3 ${isAssistant ? 'justify-start' : 'justify-end'}`}>
      {isAssistant && (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/10 text-violet-400">
          <Bot size={19} />
        </div>
      )}

      <div className="max-w-[80%] space-y-3">
        <div
          className={`rounded-2xl px-4 py-3 text-sm leading-7 ${
            isAssistant
              ? 'border border-white/10 bg-[#14141a] text-gray-200'
              : 'bg-violet-600 text-white'
          }`}
        >
          {content}
        </div>

        {isAssistant && sources.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-500">
              SOURCES ({sources.length})
            </p>

            {sources.map((source) => (
              <div
                key={source.chunk_id}
                className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-gray-400"
              >
                <FileText size={14} className="text-violet-400" />

                <span>
                  {source.page_number !== null
                    ? `Page ${source.page_number}`
                    : 'Page number unavailable'}
                </span>

                <span className="ml-auto text-gray-500">
                  {(source.similarity_score * 100).toFixed(1)}% similarity
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {!isAssistant && (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-400">
          <User size={19} />
        </div>
      )}
    </div>
  )
}
