import {
  API_BASE_URL,
  getAccessToken,
  notifySessionExpired,
  refreshSession,
} from './session'
import type { Citation } from './conversationService'

export type CellStatus = 'verified' | 'check' | 'missing'

export interface ExtractField {
  name: string
  hint: string
}

export interface ExtractCell {
  value: string
  status: CellStatus
  citation: Citation | null
  score: number
}

export interface ExtractDocument {
  document_id: string
  filename: string
}

export interface ExtractStats {
  documents: number
  failed: number
  fields: number
  cells: number
  verified: number
  check: number
  missing: number
  verified_rate: number | null
  total_ms: number
}

export type ExtractEvent =
  | { type: 'start'; documents: ExtractDocument[]; fields: string[] }
  | { type: 'row_start'; document_id: string }
  | {
      type: 'row'
      document_id: string
      filename: string
      cells: Record<string, ExtractCell>
      passages: number
      ms: number
    }
  | { type: 'row_error'; document_id: string; detail: string }
  | { type: 'done'; stats: ExtractStats }
  | { type: 'error'; detail: string }

export interface ExtractRequest {
  workspace_id: string
  fields: ExtractField[]
  document_ids?: string[]
}

/**
 * Run Extraction Studio and receive each document's row as soon as it is
 * ready (SSE). An expired access token is renewed once, like the rest of the app.
 */
export async function runExtraction(
  body: ExtractRequest,
  onEvent: (event: ExtractEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const url = `${API_BASE_URL}/extract/run`

  const send = () => {
    const token = getAccessToken()
    return fetch(url, {
      method: 'POST',
      credentials: 'include',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })
  }

  let response = await send()

  if (response.status === 401) {
    try {
      await refreshSession()
    } catch {
      notifySessionExpired()
      throw new Error('Your session has expired. Please sign in again.')
    }
    response = await send()
  }

  if (!response.ok || !response.body) {
    let detail = 'Extraction could not start.'
    try {
      const data = await response.json()
      if (typeof data?.detail === 'string') detail = data.detail
      else if (Array.isArray(data?.detail) && data.detail[0]?.msg) detail = String(data.detail[0].msg)
    } catch {
      // Not JSON: keep the generic message.
    }
    throw new Error(detail)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
    let boundary = buffer.indexOf('\n\n')

    while (boundary !== -1) {
      const raw = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      boundary = buffer.indexOf('\n\n')

      const data = raw
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')

      if (data) onEvent(JSON.parse(data) as ExtractEvent)
    }
  }
}

/** CSV that Excel opens correctly (UTF-8 BOM, quoted cells, formula-safe). */
export function toCsv(
  fields: string[],
  rows: { filename: string; cells: Record<string, ExtractCell> }[],
  withEvidence: boolean
): string {
  const quote = (value: string) => {
    // Neutralise spreadsheet formulas (CSV injection) in document text.
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
    return `"${safe.replace(/"/g, '""')}"`
  }

  const header = ['Document', ...fields.flatMap((f) => (withEvidence ? [f, `${f} (status)`, `${f} (page)`] : [f]))]
  const lines = rows.map((row) =>
    [
      row.filename,
      ...fields.flatMap((f) => {
        const cell = row.cells[f]
        if (!withEvidence) return [cell?.value ?? '']
        return [
          cell?.value ?? '',
          cell?.status ?? '',
          cell?.citation?.page_number != null ? String(cell.citation.page_number) : '',
        ]
      }),
    ]
      .map(quote)
      .join(',')
  )
  return '﻿' + [header.map(quote).join(','), ...lines].join('\r\n')
}
