import { api } from './api'

export interface AccountSession {
  id: string
  ip_address: string | null
  user_agent: string | null
  signed_in_at: string
  last_active_at: string
  expires_at: string
  is_current: boolean
}

interface SessionListResponse {
  success: boolean
  data: { sessions: AccountSession[] }
}

interface SessionActionResponse {
  success: boolean
  message: string
  sessions_ended?: number
}

/** Devices where the current user is signed in (this device first). */
export const listSessions = async (): Promise<AccountSession[]> => {
  const response = await api.get<SessionListResponse>('/account/sessions')
  return response.data.data.sessions
}

/** Sign out one other device. */
export const revokeSession = async (
  sessionId: string
): Promise<SessionActionResponse> => {
  const response = await api.delete<SessionActionResponse>(
    `/account/sessions/${encodeURIComponent(sessionId)}`
  )
  return response.data
}

/** Sign out every device except this one. */
export const revokeOtherSessions = async (): Promise<SessionActionResponse> => {
  const response = await api.post<SessionActionResponse>(
    '/account/sessions/revoke-others'
  )
  return response.data
}