import { api } from './api'

export interface GalaxyPoint {
  id: string
  document_id: string
  cluster: number
  x: number
  y: number
  z: number
  page: number | null
  chunk_index: number
  snippet: string
}

export interface GalaxyCluster {
  id: number
  label: string
  size: number
  x: number
  y: number
  z: number
}

export interface GalaxyDocument {
  document_id: string
  filename: string
  file_type: string
  color: number
  points: number
}

export interface Galaxy {
  points: GalaxyPoint[]
  clusters: GalaxyCluster[]
  documents: GalaxyDocument[]
  stats: {
    points: number
    documents?: number
    clusters?: number
    dimensions?: number
    variance?: number[]
    truncated?: boolean
  }
}

export interface ProbeResult {
  x: number
  y: number
  z: number
  matches: { id: string; similarity: number }[]
}

export const getGalaxy = async (workspaceId: string): Promise<Galaxy> => {
  const response = await api.get<{ data: Galaxy }>('/galaxy', {
    params: { workspace_id: workspaceId },
    timeout: 60000,
  })
  return response.data.data
}

export const probeGalaxy = async (
  workspaceId: string,
  query: string,
  topK = 6
): Promise<ProbeResult> => {
  const response = await api.post<{ data: ProbeResult }>(
    '/galaxy/probe',
    { workspace_id: workspaceId, query, top_k: topK },
    { timeout: 60000 }
  )
  return response.data.data
}
