import { api } from './api'
import type { DocumentItem } from './documentService'

export interface UploadDocumentResponse {
  success: boolean
  message: string
  data: DocumentItem
}

/**
 * Upload one file. The server answers as soon as the file is saved
 * (status "processing"); text extraction continues in the background.
 */
export const uploadDocument = async (
  file: File,
  workspaceId: string,
  onProgress?: (percent: number) => void
): Promise<UploadDocumentResponse> => {
  const formData = new FormData()

  formData.append('file', file)
  formData.append('workspace_id', workspaceId)

  const response = await api.post<UploadDocumentResponse>(
    '/documents/upload',
    formData,
    {
      timeout: 120000,
      onUploadProgress: (event) => {
        if (onProgress && event.total) {
          onProgress(Math.round((event.loaded / event.total) * 100))
        }
      },
    }
  )

  return response.data
}
