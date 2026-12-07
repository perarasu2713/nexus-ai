import axios from 'axios'

/**
 * Turn any API error into one readable sentence.
 *
 * FastAPI returns `detail` either as a string (our own errors) or as a
 * list of validation errors (Pydantic). Rendering that list directly
 * would crash React, so it is converted here.
 */
export function getErrorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { detail?: unknown } | undefined
    const detail = data?.detail

    if (typeof detail === 'string' && detail.trim()) {
      return detail
    }

    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: unknown }

      if (typeof first?.msg === 'string') {
        return first.msg.replace(/^Value error,\s*/, '')
      }
    }

    if (error.code === 'ECONNABORTED') {
      return 'The request timed out. Please try again.'
    }

    if (!error.response) {
      return 'Cannot reach the server. Please check your connection.'
    }
  }

  if (error instanceof Error && error.message) {
    return error.message
  }

  return fallback
}