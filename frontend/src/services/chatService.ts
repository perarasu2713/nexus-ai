import { api } from './api'

// Chat request
export interface ChatRequest {
  question: string
  /** Workspace to search. Always sent by the app. */
  workspace_id?: string
  document_id?: string
  top_k?: number
}

// Source references
export interface ChatSource {
  chunk_id: string
  document_id: string
  chunk_index: number
  page_number: number | null
  similarity_score: number
}

// Chat response
export interface ChatResponse {
  question: string
  answer: string
  sources: ChatSource[]
  retrieved_chunks: number
}

// Backend API response
interface ChatApiResponse {
  success: boolean
  data: ChatResponse
}

// Send authenticated chat request (token added by the api interceptor)
export const sendChatMessage = async (
  request: ChatRequest
): Promise<ChatResponse> => {
  const response = await api.post<ChatApiResponse>('/chat', request, {
    // Local AI generation can take longer than the default 15 seconds,
    // especially the first answer while the model loads.
    timeout: 120000,
  })

  return response.data.data
}