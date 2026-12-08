import { api } from './api'
import {
  API_BASE_URL,
  getAccessToken,
  notifySessionExpired,
  refreshSession,
} from './session'

export interface Citation {
  index: number
  chunk_id: string
  document_id: string
  filename: string
  chunk_index: number
  page_number: number | null
  similarity_score: number
  snippet: string
}

export interface ConversationSummary {
  id: string
  title: string
  workspace_id: string
  created_at: string | null
  updated_at: string | null
}

// ---------- RAG X-Ray ----------

export type StageKey = 'expand' | 'retrieve' | 'rerank' | 'generate' | 'verify'
export type StageStatus = 'running' | 'done' | 'skipped'

export interface TraceStage {
  key: StageKey
  label: string
  status: StageStatus
  ms: number | null
  detail: Record<string, unknown>
}

export interface GroundedSentence {
  text: string
  support: number
  source: number
  level: 'strong' | 'partial' | 'weak'
}

export interface RagTrace {
  mode: 'deep' | 'standard'
  stages: TraceStage[]
  chunks?: {
    index: number
    filename: string
    page: number | null
    vector: number
    keyword: number
    rerank: number | null
    queries: number | null
  }[]
  grounding?: {
    confidence: number
    sentences: GroundedSentence[]
    weak: number
  }
  total_ms?: number
}

export interface ConversationMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  citations: Citation[]
  trace?: RagTrace | null
  created_at: string | null
}

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[]
}

const conv = (id: string) => `/conversations/${encodeURIComponent(id)}`

export const listConversations = async (
  workspaceId: string
): Promise<ConversationSummary[]> => {
  const response = await api.get<{ data: ConversationSummary[] }>('/conversations', {
    params: { workspace_id: workspaceId },
  })
  return response.data.data
}

export const createConversation = async (
  workspaceId: string
): Promise<ConversationSummary> => {
  const response = await api.post<{ data: ConversationSummary }>('/conversations', {
    workspace_id: workspaceId,
  })
  return response.data.data
}

export const getConversation = async (id: string): Promise<ConversationDetail> => {
  const response = await api.get<{ data: ConversationDetail }>(conv(id))
  return response.data.data
}

export const renameConversation = async (
  id: string,
  title: string
): Promise<ConversationSummary> => {
  const response = await api.patch<{ data: ConversationSummary }>(conv(id), { title })
  return response.data.data
}

export const deleteConversation = async (id: string): Promise<void> => {
  await api.delete(conv(id))
}

// ---------- streaming ----------

export interface StreamRequest {
  question?: string
  document_id?: string
  top_k?: number
  regenerate?: boolean
  /** Deep RAG: query expansion + rank fusion + re-ranking. */
  deep?: boolean
}

export interface StreamDone {
  conversation: ConversationSummary
  user_message: ConversationMessage
  assistant_message: ConversationMessage
}

export interface StreamHandlers {
  onSources: (sources: Citation[]) => void
  onToken: (token: string) => void
  onDone: (result: StreamDone) => void
  onError: (detail: string) => void
  onStage?: (stage: TraceStage) => void
}

type StreamEvent =
  | { type: 'meta'; sources: Citation[] }
  | { type: 'token'; content: string }
  | ({ type: 'done' } & StreamDone)
  | { type: 'error'; detail: string }
  | ({ type: 'stage' } & TraceStage)

/**
 * Ask a question and read the answer as it is generated (Server-Sent Events).
 *
 * Uses fetch (axios can't read a response while it streams). The access
 * token is attached like the api interceptor does, and an expired token
 * is renewed once, exactly like the rest of the app.
 */
export async function streamMessage(
  conversationId: string,
  body: StreamRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const url = `${API_BASE_URL}${conv(conversationId)}/messages/stream`

  const send = () => {
    const token = getAccessToken()
    return fetch(url, {
      method: 'POST',
      credentials: 'include',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })
  }

  let response = await send()

  if (response.status === 401) {
    try {
      await refreshSession()
    } catch {
      notifySessionExpired()
      throw new Error('Your session has expired. Please sign in again.')
    }
    response = await send()
  }

  if (!response.ok || !response.body) {
    let detail = 'The request failed. Please try again.'
    try {
      const data = await response.json()
      if (typeof data?.detail === 'string') detail = data.detail
    } catch {
      // Not JSON: keep the generic message.
    }
    throw new Error(detail)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')

    let boundary = buffer.indexOf('\n\n')

    while (boundary !== -1) {
      const raw = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      boundary = buffer.indexOf('\n\n')

      const data = raw
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')

      if (!data) continue

      const event = JSON.parse(data) as StreamEvent

      if (event.type === 'meta') handlers.onSources(event.sources)
      else if (event.type === 'token') handlers.onToken(event.content)
      else if (event.type === 'done') handlers.onDone(event)
      else if (event.type === 'error') handlers.onError(event.detail)
      else if (event.type === 'stage') {
        const { type: _type, ...stage } = event
        handlers.onStage?.(stage)
      }
    }
  }
}
