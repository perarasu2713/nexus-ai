import { api } from './api'
import type { DocumentStatus } from './documentService'

export interface WorkspaceStats {
  role: string
  documents: {
    total: number
    completed: number
    processing: number
    failed: number
    storage_bytes: number
    chunks: number
  }
  conversations: number
  questions_asked: number
  members: number
  recent_documents: {
    document_id: string
    filename: string
    file_type: string
    status: DocumentStatus
    created_at: string | null
  }[]
}

export const getWorkspaceStats = async (
  workspaceId: string
): Promise<WorkspaceStats> => {
  const response = await api.get<{ data: WorkspaceStats }>('/stats', {
    params: { workspace_id: workspaceId },
  })
  return response.data.data
}
