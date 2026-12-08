import { api } from './api'

export type QuizDifficulty = 'easy' | 'medium' | 'hard'

export interface QuizQuestion {
  id: number
  question: string
  options: string[]
  answer_index: number
  explanation: string
  source: {
    chunk_id: string
    page_number: number | null
    snippet: string
  }
}

export interface Quiz {
  document_id: string
  filename: string
  file_type: string
  difficulty: QuizDifficulty
  questions: QuizQuestion[]
}

/** Generate a quiz from one document with the local AI model. */
export const generateQuiz = async (
  documentId: string,
  count: number,
  difficulty: QuizDifficulty
): Promise<Quiz> => {
  const response = await api.post<{ data: Quiz }>(
    `/documents/${encodeURIComponent(documentId)}/quiz`,
    { count, difficulty },
    // The local model writes every question: allow plenty of time.
    { timeout: 300000 }
  )
  return response.data.data
}
