
import { api } from './api'

export interface AuthUser {
  id: string
  full_name: string
  email: string
  is_active: boolean
}

export interface AuthResponse {
  success: boolean
  message: string
  data: {
    access_token: string
    token_type: string
    user: AuthUser
    workspace: {
      id: string
      name: string
    }
  }
}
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
  const response = await api.post<AuthResponse>(
    '/auth/register',
    data
  )

  return response.data
}

export const loginUser = async (
  data: LoginRequest
): Promise<AuthResponse> => {
  const response = await api.post<AuthResponse>(
    '/auth/login',
    data
  )

  return response.data
}

