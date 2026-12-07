import { useState } from 'react'
import { Sparkles, Bot, RotateCcw } from 'lucide-react'

import ChatMessage from './ChatMessage'
import ChatInput from './ChatInput'
import { sendChatMessage } from '../../services/chatService'
import type { ChatSource } from '../../services/chatService'

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources?: ChatSource[]
}

interface ChatWindowProps {
  /** The workspace whose documents the assistant may search. */
  workspaceId: string
  selectedDocumentId?: string | null
}

export default function ChatWindow({
  workspaceId,
  selectedDocumentId = null,
}: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSendMessage = async (question: string) => {
    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: question,
    }

    setMessages((previous) => [...previous, userMessage])
    setIsLoading(true)
    setError('')

    try {
      const response = await sendChatMessage({
        question,
        workspace_id: workspaceId,
        document_id: selectedDocumentId || undefined,
        top_k: 3,
      })

      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: response.answer,
        sources: response.sources,
      }

      setMessages((previous) => [...previous, assistantMessage])
    } catch (err) {
      console.error('Chat API error:', err)
      setError(
        'Unable to get a response. Please check that the backend and Ollama are running, then try again.'
      )
    } finally {
      setIsLoading(false)
    }
  }

  const clearConversation = () => {
    setMessages([])
    setError('')
  }

  return (
    <div className="flex min-h-[600px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d0d12]">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-400">
            <Sparkles size={20} />
          </div>

          <div>
            <h2 className="text-sm font-semibold text-white">
              NEXUS AI Assistant
            </h2>
            <p className="text-xs text-gray-500">
              Enterprise Knowledge Intelligence
            </p>
          </div>
        </div>

        <button
          onClick={clearConversation}
          disabled={messages.length === 0 || isLoading}
          className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-400 transition hover:bg-white/5 disabled:opacity-30"
        >
          <RotateCcw size={14} />
          Clear
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-violet-500/20 bg-violet-500/10 text-violet-400">
              <Bot size={30} />
            </div>

            <h3 className="text-lg font-semibold text-white">
              Welcome to NEXUS AI
            </h3>

            <p className="mt-2 max-w-sm text-sm leading-6 text-gray-500">
              Ask questions about your uploaded documents.
              I'll retrieve relevant information and provide
              answers with source references.
            </p>
          </div>
        ) : (
          messages.map((message) => (
            <ChatMessage
              key={message.id}
              role={message.role}
              content={message.content}
              sources={message.sources}
            />
          ))
        )}

        {isLoading && (
          <div className="flex items-center gap-3 text-sm text-gray-400">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10 text-violet-400">
              <Bot size={19} />
            </div>
            <span className="animate-pulse">
              NEXUS AI is thinking...
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}
      </div>

      <div className="border-t border-white/10 p-4">
        <ChatInput
          onSend={handleSendMessage}
          isLoading={isLoading}
        />

        <p className="mt-3 text-center text-[11px] text-gray-600">
          Powered by local AI · Your documents stay in your knowledge base
        </p>
      </div>
    </div>
  )
}