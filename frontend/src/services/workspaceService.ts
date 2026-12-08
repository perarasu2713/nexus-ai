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

export interface DeletedWorkspace {
  id: string
  name: string
  deleted_at: string
  restore_until: string
}

interface MessageResponse {
  success: boolean
  message: string
}

const ws = (workspaceId: string) => `/workspaces/${encodeURIComponent(workspaceId)}`

/** One workspace's details (any member). */
export const getWorkspace = async (
  workspaceId: string
): Promise<WorkspaceSummary> => {
  const response = await api.get<WorkspaceResponse>(ws(workspaceId))
  return response.data.data.workspace
}

/** Rename or change the description (admins and owners). */
export const updateWorkspace = async (
  workspaceId: string,
  data: { name?: string; description?: string | null }
): Promise<WorkspaceSummary> => {
  const response = await api.patch<WorkspaceResponse>(ws(workspaceId), data)
  return response.data.data.workspace
}

/** Make another member the owner (owner only, password required). */
export const transferOwnership = async (
  workspaceId: string,
  newOwnerId: string,
  password: string
): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>(
    `${ws(workspaceId)}/transfer-ownership`,
    { new_owner_id: newOwnerId, password }
  )
  return response.data
}

/** Soft-delete a workspace (owner only, name + password confirmation). */
export const deleteWorkspace = async (
  workspaceId: string,
  confirmName: string,
  password: string
): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>(`${ws(workspaceId)}/delete`, {
    confirm_name: confirmName,
    password,
  })
  return response.data
}

/** Workspaces you own that were deleted and can still be restored. */
export const listDeletedWorkspaces = async (): Promise<DeletedWorkspace[]> => {
  const response = await api.get<{
    success: boolean
    data: { workspaces: DeletedWorkspace[] }
  }>('/workspaces/deleted')
  return response.data.data.workspaces
}

/** Restore a deleted workspace within 30 days. */
export const restoreWorkspace = async (
  workspaceId: string
): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>(`${ws(workspaceId)}/restore`)
  return response.data
}