import axios from 'axios'

/**
 * Session state for NEXUS AI.
 *
 * - The access token lives ONLY in memory (this module). It is never
 *   written to localStorage or sessionStorage, so injected scripts
 *   cannot read it from storage.
 * - The refresh token lives in an HttpOnly cookie that JavaScript
 *   cannot read. The browser sends it automatically to /api/v1/auth.
 *
 * This file deliberately does not import `api.ts`, to avoid a
 * circular import (api.ts imports from here).
 */

export const API_BASE_URL: string =
  import.meta.env.VITE_API_URL || '/api/v1'

export interface AuthUser {
  id: string
  full_name: string
  email: string
  is_active: boolean
  email_verified: boolean
}

export interface AuthWorkspace {
  id: string
  name: string
}

export interface AuthResponse {
  success: boolean
  message: string
  data: {
    access_token: string
    token_type: string
    expires_in: number
    user: AuthUser
    workspace: AuthWorkspace
  }
}

let accessToken: string | null = null
let refreshPromise: Promise<AuthResponse> | null = null
let sessionExpiredHandler: (() => void) | null = null

export const getAccessToken = (): string | null => accessToken

export const setAccessToken = (token: string | null): void => {
  accessToken = token
}

/** Register what the app should do when the session can't be renewed. */
export const onSessionExpired = (handler: (() => void) | null): void => {
  sessionExpiredHandler = handler
}

export const notifySessionExpired = (): void => {
  accessToken = null
  sessionExpiredHandler?.()
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

async function requestNewAccessToken(): Promise<AuthResponse> {
  // Attempt twice: a 409 means another tab refreshed a moment ago and
  // the browser already holds the new cookie, so a short retry works.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await axios.post<AuthResponse>(
        `${API_BASE_URL}/auth/refresh`,
        null,
        { withCredentials: true, timeout: 15000 }
      )

      setAccessToken(response.data.data.access_token)
      return response.data
    } catch (error) {
      const isRace =
        axios.isAxiosError(error) && error.response?.status === 409

      if (isRace && attempt === 0) {
        await wait(600)
        continue
      }

      setAccessToken(null)
      throw error
    }
  }

  setAccessToken(null)
  throw new Error('Session refresh failed.')
}

/**
 * Get a new access token using the refresh cookie.
 *
 * Concurrent callers share one request, so several failing API calls
 * trigger only a single refresh.
 */
export const refreshSession = (): Promise<AuthResponse> => {
  if (!refreshPromise) {
    refreshPromise = requestNewAccessToken().finally(() => {
      refreshPromise = null
    })
  }

  return refreshPromise
}