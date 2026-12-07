import { api } from './api'
import {
  refreshSession,
  setAccessToken,
  type AuthResponse,
} from './session'

export type { AuthUser, AuthResponse, AuthWorkspace } from './session'

export interface RegisterRequest {
  full_name: string
  email: string
  password: string
}

export interface LoginRequest {
  email: string
  password: string
}

export const registerUser = async (
  data: RegisterRequest
): Promise<AuthResponse> => {
  const response = await api.post<AuthResponse>('/auth/register', data)
  setAccessToken(response.data.data.access_token)
  return response.data
}

export const loginUser = async (
  data: LoginRequest
): Promise<AuthResponse> => {
  const response = await api.post<AuthResponse>('/auth/login', data)
  setAccessToken(response.data.data.access_token)
  return response.data
}

/** Restore a session after a page reload, using the refresh cookie. */
export const restoreSession = (): Promise<AuthResponse> => refreshSession()

/** End the session on the server and forget the access token. */
export const logoutUser = async (): Promise<void> => {
  try {
    await api.post('/auth/logout')
  } finally {
    setAccessToken(null)
  }
}