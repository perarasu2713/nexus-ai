/**
 * Client-side copy of the backend password policy
 * (backend/app/schemas/auth.py). The backend always re-checks.
 */
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_BYTES = 72

export const PASSWORD_HINT =
  'At least 8 characters, including a letter and a number.'

export function validatePassword(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`
  }

  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return 'Password is too long (maximum 72 characters).'
  }

  if (!/[A-Za-z]/.test(password)) {
    return 'Password must contain at least one letter.'
  }

  if (!/\d/.test(password)) {
    return 'Password must contain at least one number.'
  }

  return null
}