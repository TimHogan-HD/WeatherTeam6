import type { Request, Response } from 'express'
import { describeError } from './describeError.js'
import { logger } from './logger.js'

export { describeError }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A named route parameter, or undefined. Express 5 types every param as
 * `string | string[]` because a `*splat` matches as an array; no route here
 * has one, so an array can only be a route changed under this reader, and it
 * reads as absent (a 404 through `isUuid`), never as a joined string.
 */
export function routeParam(req: Request, name: string): string | undefined {
  const value: unknown = req.params[name]
  return typeof value === 'string' ? value : undefined
}

// Route params feed uuid columns; an unvalidated value makes Postgres throw
// (22P02), turning a bad id into a 500 instead of a 404.
export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

/**
 * Upper bound on a user-supplied name (location, trip, wall). The columns are
 * `text` and unbounded, and the database has a hard 512 MB cap, so the bound
 * lives here rather than in the schema.
 */
export const MAX_NAME_LENGTH = 200

/**
 * True when any string or key in a parsed JSON body holds a NUL character.
 * Postgres can store one in neither `text` nor `jsonb`, so it would surface as
 * a 500 from whichever insert or lookup met it first. Walked with a list rather
 * than by recursion: a small body can nest deep enough to exhaust the stack.
 */
export function containsNul(body: unknown): boolean {
  const pending: unknown[] = [body]
  while (pending.length > 0) {
    const value = pending.pop()
    if (typeof value === 'string') {
      if (value.includes('\0')) return true
    } else if (Array.isArray(value)) {
      for (const item of value as unknown[]) pending.push(item)
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) pending.push(key, item)
    }
  }
  return false
}

/** Upper bound on a free-text search query (crag search, place geocoding). */
export const MAX_QUERY_LENGTH = 100

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * A real calendar date in `YYYY-MM-DD`. Postgres rejects `2026-02-30` with a
 * 22008 that would otherwise surface as a 500; this makes it a 400. Two valid
 * values compare correctly as strings.
 */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

// Log the real error server-side; never echo driver/internal messages to clients.
export function sendServerError(res: Response, err: unknown, route: string): void {
  logger.error({ route, err: describeError(err) }, 'route handler failed')
  res.status(500).json({ data: null, error: 'Internal server error', status: 500 })
}
