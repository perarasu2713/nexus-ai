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

// Token is added automatically by the api interceptor.
export const uploadDocument = async (
  file: File,
  workspaceId: string
): Promise<UploadDocumentResponse> => {
  const formData = new FormData()

  formData.append('file', file)
  formData.append('workspace_id', workspaceId)

  const response = await api.post<UploadDocumentResponse>(
    '/documents/upload',
    formData,
    {
      // Text extraction and embedding can take a while for large files.
      timeout: 300000,
    }
  )

  return response.data
}