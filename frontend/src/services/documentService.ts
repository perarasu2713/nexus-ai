import { api } from './api'

export type DocumentStatus = 'processing' | 'completed' | 'failed' | 'uploaded'

export interface DocumentItem {
  document_id: string
  filename: string
  file_type: string
  file_size: number
  status: DocumentStatus
  workspace_id: string
  uploaded_by: string | null
  chunk_count: number
  created_at: string | null
  updated_at: string | null
}

export interface DocumentListResponse {
  success: boolean
  total_documents: number
  data: DocumentItem[]
}

export interface DocumentSummary {
  document_id: string
  filename: string
  summary: string
  partial: boolean
}

const doc = (id: string) => `/documents/${encodeURIComponent(id)}`

// Token is added automatically by the api interceptor.
export const getDocuments = async (
  workspaceId: string
): Promise<DocumentListResponse> => {
  const response = await api.get<DocumentListResponse>('/documents', {
    params: {
      workspace_id: workspaceId,
    },
  })

  return response.data
}

export const deleteDocument = async (documentId: string): Promise<void> => {
  await api.delete(doc(documentId))
}

/** Download through the API (so the access token is sent), then save. */
export const downloadDocument = async (document: DocumentItem): Promise<void> => {
  const response = await api.get<Blob>(`${doc(document.document_id)}/download`, {
    responseType: 'blob',
    timeout: 120000,
  })

  const url = URL.createObjectURL(response.data)
  const link = window.document.createElement('a')
  link.href = url
  link.download = document.filename
  window.document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const summarizeDocument = async (
  documentId: string
): Promise<DocumentSummary> => {
  const response = await api.post<{ data: DocumentSummary }>(
    `${doc(documentId)}/summary`,
    null,
    // The local model reads the document first: allow time.
    { timeout: 300000 }
  )
  return response.data.data
}

// ---------- Source Lens ----------

export interface DocumentChunk {
  chunk_id: string
  document_id: string
  filename: string
  file_type: string
  chunk_index: number
  page_number: number | null
  content: string
}

/** Full text of one cited passage (for highlighting). */
export const getDocumentChunk = async (
  documentId: string,
  chunkId: string
): Promise<DocumentChunk> => {
  const response = await api.get<{ data: DocumentChunk }>(
    `${doc(documentId)}/chunks/${encodeURIComponent(chunkId)}`
  )
  return response.data.data
}

/** The original file's bytes, fetched with the access token. */
export const getDocumentFile = async (documentId: string): Promise<ArrayBuffer> => {
  const response = await api.get<ArrayBuffer>(`${doc(documentId)}/download`, {
    responseType: 'arraybuffer',
    timeout: 120000,
  })
  return response.data
}
