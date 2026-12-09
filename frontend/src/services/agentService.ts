import {
  API_BASE_URL,
  getAccessToken,
  notifySessionExpired,
  refreshSession,
} from './session'
import type { Citation, GroundedSentence } from './conversationService'

export type AgentDepth = 'quick' | 'thorough'
export type AgentStepKind = 'plan' | 'research' | 'reflect' | 'write' | 'verify'
export type AgentStepStatus = 'running' | 'done' | 'skipped'

export interface AgentStep {
  id: string
  kind: AgentStepKind
  label: string
  status: AgentStepStatus
  ms: number | null
  detail: {
    questions?: string[]
    question?: string
    finding?: string
    sources?: Citation[]
    follow_up?: boolean | string | null
    confidence?: number
    weak?: number
    tokens?: number
    tokens_per_sec?: number | null
  }
}

export interface AgentResult {
  report: string
  sources: Citation[]
  grounding: { confidence: number; weak: number; sentences: GroundedSentence[] } | null
  stats: {
    total_ms: number
    llm_calls: number
    questions: number
    sources: number
    documents: number
  }
}

export type AgentEvent =
  | ({ type: 'step' } & AgentStep)
  | { type: 'sources'; sources: Citation[] }
  | { type: 'token'; content: string }
  | ({ type: 'done' } & AgentResult)
  | { type: 'error'; detail: string }

export interface ResearchRequest {
  workspace_id: string
  goal: string
  depth: AgentDepth
  document_id?: string
}

/**
 * Run the Research Agent and receive every step as it happens (SSE).
 * Authentication works like the rest of the app: an expired access
 * token is renewed once with the refresh cookie.
 */
export async function runResearch(
  body: ResearchRequest,
  onEvent: (event: AgentEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const url = `${API_BASE_URL}/agent/research`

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
    let detail = 'The research agent could not start.'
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

      if (data) onEvent(JSON.parse(data) as AgentEvent)
    }
  }
}
