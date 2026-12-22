import { ApiError } from './api.js'

/**
 * What a failed save says. `ApiError` means the server answered and refused or
 * broke, so the reader's connection is not the thing to check; anything else
 * is a request that never got an answer.
 */
export function saveFailedLine(what: string, error: unknown): string {
  return error instanceof ApiError ? `${what} Try again.` : `${what} Check your connection and try again.`
}
