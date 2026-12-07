
import { api } from './api'

// Chat request
export interface ChatRequest {
  question: string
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

// Send authenticated chat request
export const sendChatMessage = async (
  request: ChatRequest
): Promise<ChatResponse> => {
  const token = sessionStorage.getItem('nexus_token')

  if (!token) {
    throw new Error(
      'Authentication token missing. Please log in again.'
    )
  }

   const response = await api.post<ChatApiResponse>(
    '/chat',
    request,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      // Local AI generation can take longer than the default 15 seconds,
      // especially the first answer while the model loads.
      timeout: 120000,
    }
  )

  return response.data.data
}
