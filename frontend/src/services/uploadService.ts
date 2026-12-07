
import { api } from './api'

export interface UploadDocumentResponse {
  success: boolean
  message: string
  data: {
    document_id: string
    filename: string
    file_type: string
    file_size: number
    total_chunks: number
    status: string
  }
}

export const uploadDocument = async (
  file: File,
  workspaceId: string
): Promise<UploadDocumentResponse> => {
  const formData = new FormData()

  formData.append('file', file)
  formData.append('workspace_id', workspaceId)

  const token = sessionStorage.getItem('nexus_token')

  if (!token) {
    throw new Error('Authentication required. Please sign in again.')
  }

  const response = await api.post<UploadDocumentResponse>(
    '/documents/upload',
    formData,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  )

  return response.data
}
