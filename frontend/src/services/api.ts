import axios, {
  type AxiosError,
  type InternalAxiosRequestConfig,
} from 'axios'

import {
  API_BASE_URL,
  getAccessToken,
  notifySessionExpired,
  refreshSession,
} from './session'

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: true,
})

type RetriableRequest = InternalAxiosRequestConfig & { _retried?: boolean }

/**
 * Endpoints that must never trigger an automatic session refresh:
 * they either work without a session, or are part of the refresh /
 * sign-out flow itself (a 401 from them is a real answer, not an
 * expired access token).
 *
 * Every other endpoint, including /auth/change-password and
 * /auth/resend-verification, renews an expired access token and
 * retries once.
 */
const NO_REFRESH_ENDPOINTS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/verify-email',
])

const isNoRefreshEndpoint = (url: string | undefined): boolean => {
  if (!url) return false
  const path = url.split('?')[0].replace(/\/+$/, '')
  return NO_REFRESH_ENDPOINTS.has(path)
}

// Attach the in-memory access token to every request.
api.interceptors.request.use((config) => {
  const token = getAccessToken()

  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`)
  }

  return config
})

// On 401, renew the session once and retry the original request.
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetriableRequest | undefined
    const status = error.response?.status

    if (
      status !== 401 ||
      !original ||
      original._retried ||
      isNoRefreshEndpoint(original.url)
    ) {
      return Promise.reject(error)
    }

    original._retried = true

    try {
      await refreshSession()
    } catch {
      notifySessionExpired()
      return Promise.reject(error)
    }

    return api(original)
  }
)

export interface HealthResponse {
  status: string
  backend: string
  application: string
}

export const checkBackendHealth = async () => {
  const response = await api.get<HealthResponse>('/health')
  return response.data
}