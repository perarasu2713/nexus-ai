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