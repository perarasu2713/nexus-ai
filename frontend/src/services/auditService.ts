import { api } from './api'

export interface AuditEvent {
  id: string
  action: string
  resource_type: string | null
  resource_id: string | null
  details: Record<string, unknown> | null
  created_at: string
}

export interface AuditPage {
  data: AuditEvent[]
  pagination: {
    page: number
    page_size: number
    total: number
    total_pages: number
  }
}

/** The signed-in user's own activity, newest first. */
export const getMyActivity = async (
  page: number,
  pageSize = 20
): Promise<AuditPage> => {
  const response = await api.get<AuditPage>('/audit-logs', {
    params: { page, page_size: pageSize },
  })
  return response.data
}
