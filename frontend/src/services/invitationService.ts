import { api } from './api'

export type InvitableRole = 'admin' | 'editor' | 'viewer'

export interface PendingInvitation {
  id: string
  email: string
  role: InvitableRole
  expires_at: string
  created_at: string | null
}

export interface InvitationPreview {
  workspace_name: string | null
  inviter_name: string | null
  email: string
  role: InvitableRole
  expires_at: string
}

export interface AcceptedWorkspace {
  id: string
  name: string
  role: string
}

interface MessageResponse {
  success: boolean
  message: string
}

/** Invite someone by email (workspace admins and owners). */
export const inviteMember = async (
  workspaceId: string,
  email: string,
  role: InvitableRole
): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>(
    `/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
    { email, role }
  )
  return response.data
}

/** Pending invitations of a workspace (admins and owners). */
export const listInvitations = async (
  workspaceId: string
): Promise<PendingInvitation[]> => {
  const response = await api.get<{
    success: boolean
    data: { invitations: PendingInvitation[] }
  }>(`/workspaces/${encodeURIComponent(workspaceId)}/invitations`)
  return response.data.data.invitations
}

/** Cancel a pending invitation so its link stops working. */
export const revokeInvitation = async (
  workspaceId: string,
  invitationId: string
): Promise<MessageResponse> => {
  const response = await api.delete<MessageResponse>(
    `/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}`
  )
  return response.data
}

/** What an invitation link is for (works without signing in). */
export const previewInvitation = async (
  token: string
): Promise<InvitationPreview> => {
  const response = await api.post<{ success: boolean; data: InvitationPreview }>(
    '/invitations/preview',
    { token }
  )
  return response.data.data
}

/** Join the workspace (must be signed in with the invited email). */
export const acceptInvitation = async (
  token: string
): Promise<{ message: string; workspace: AcceptedWorkspace }> => {
  const response = await api.post<{
    success: boolean
    message: string
    data: { workspace: AcceptedWorkspace }
  }>('/invitations/accept', { token })
  return { message: response.data.message, workspace: response.data.data.workspace }
}