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
    const isAuthEndpoint = original?.url?.startsWith('/auth/') ?? false

    if (status !== 401 || !original || original._retried || isAuthEndpoint) {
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