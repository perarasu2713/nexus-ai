import { api } from './api'

export type WorkspaceRole = 'owner' | 'admin' | 'editor' | 'viewer'

export interface WorkspaceSummary {
  id: string
  name: string
  description: string | null
  role: WorkspaceRole
  member_count: number
  created_at: string | null
  updated_at: string | null
}

interface WorkspaceListResponse {
  success: boolean
  data: { workspaces: WorkspaceSummary[] }
}

interface WorkspaceResponse {
  success: boolean
  message: string
  data: { workspace: WorkspaceSummary }
}

export interface CreateWorkspaceRequest {
  name: string
  description?: string
}

/** Every workspace the signed-in user is a member of (owned first). */
export const listWorkspaces = async (): Promise<WorkspaceSummary[]> => {
  const response = await api.get<WorkspaceListResponse>('/workspaces')
  return response.data.data.workspaces
}

/** Create a workspace; the current user becomes its owner. */
export const createWorkspace = async (
  data: CreateWorkspaceRequest
): Promise<WorkspaceSummary> => {
  const response = await api.post<WorkspaceResponse>('/workspaces', data)
  return response.data.data.workspace
}