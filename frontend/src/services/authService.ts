import axios from 'axios'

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

export interface ChangePasswordRequest {
  current_password: string
  new_password: string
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

/**
 * Change the password. The server ends every session and returns a
 * fresh one for this device, so the new access token is stored here.
 */
export const changePassword = async (
  data: ChangePasswordRequest
): Promise<AuthResponse> => {
  const response = await api.post<AuthResponse>('/auth/change-password', data)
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

export interface MessageResponse {
  success: boolean
  message: string
}

/** Ask for a reset link. The answer is the same whether or not the account exists. */
export const requestPasswordReset = async (
  email: string
): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>('/auth/forgot-password', {
    email,
  })
  return response.data
}

/** Set a new password using the token from the reset email. */
export const resetPassword = async (
  token: string,
  newPassword: string
): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>('/auth/reset-password', {
    token,
    new_password: newPassword,
  })
  setAccessToken(null)
  return response.data
}

/** Confirm an email address with the token from the verification email. */
export const verifyEmail = async (token: string): Promise<MessageResponse> => {
  const response = await api.post<MessageResponse>('/auth/verify-email', {
    token,
  })
  return response.data
}

export interface ResendVerificationResponse extends MessageResponse {
  already_verified: boolean
}

/**
 * Send a new verification email to the signed-in user.
 *
 * The api client does not auto-refresh /auth/ URLs, so if the access
 * token has expired (401), renew the session once and retry.
 */
export const resendVerification =
  async (): Promise<ResendVerificationResponse> => {
    const send = () =>
      api.post<ResendVerificationResponse>('/auth/resend-verification')

    try {
      return (await send()).data
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        await refreshSession()
        return (await send()).data
      }
      throw error
    }
  }