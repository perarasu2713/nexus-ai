
import axios from 'axios'

const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  'http://127.0.0.1:8000/api/v1'

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
})

export interface HealthResponse {
  status: string
  backend: string
  application: string
}

export const checkBackendHealth = async () => {
  const response = await api.get<HealthResponse>('/health')
  return response.data
}
