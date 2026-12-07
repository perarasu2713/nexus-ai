import { api } from './api'
import type { WorkspaceRole } from './workspaceService'

export interface WorkspaceMemberInfo {
  user_id: string
  full_name: string
  email: string
  role: WorkspaceRole
  joined_at: string | null
  is_me: boolean
}

interface MessageResponse {
  success: boolean
  message: string
}

const base = (workspaceId: string) =>
  `/workspaces/${encodeURIComponent(workspaceId)}`

/** Everyone in the workspace (any member may see this). */
export const listMembers = async (
  workspaceId: string
): Promise<{ members: WorkspaceMemberInfo[]; myRole: WorkspaceRole }> => {
  const response = await api.get<{
    success: boolean
    data: { members: WorkspaceMemberInfo[]; my_role: WorkspaceRole }
  }>(`${base(workspaceId)}/members`)
  return { members: response.data.data.members, myRole: response.data.data.my_role }
}

/** Change another member's role (admins and owners). */
export const changeMemberRole = async (
  workspaceId: string,
  userId: string,
  role: Exclude<WorkspaceRole, 'owner'>
): Promise<MessageResponse> => {
  const response = await api.patch<MessageResponse>(
    `${base(workspaceId)}/members/${encodeURIComponent(userId)}`,
    { role }
  )
  return response.data
}

/** Remove another member (admins and owners). */
export const removeMember = async (
  workspaceId: string,
  userId: string
): Promise<MessageResponse> => {
  const response = await api.delete<MessageResponse>(
    `${base(workspaceId)}/members/${encodeURIComponent(userId)}`
  )
  return response.data
}

/** Leave the workspace (not allowed for the owner). */
export const leaveWorkspace = async (
  workspaceId: string
): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>(`${base(workspaceId)}/leave`)
  return response.data
}