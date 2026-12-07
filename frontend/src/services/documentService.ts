
import { api } from './api'

export interface DocumentItem {
  document_id: string
  filename: string
  file_type: string
  file_size: number
  status: string
  workspace_id: string
  uploaded_by: string
}

export interface DocumentListResponse {
  success: boolean
  total_documents: number
  data: DocumentItem[]
}

export const getDocuments = async (
  workspaceId: string
): Promise<DocumentListResponse> => {
  const token = sessionStorage.getItem('nexus_token')

  if (!token) {
    throw new Error('Authentication required. Please sign in again.')
  }

  const response = await api.get<DocumentListResponse>(
    '/documents',
    {
      params: {
        workspace_id: workspaceId,
      },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  )

  return response.data
}
