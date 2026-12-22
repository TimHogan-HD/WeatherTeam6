import type { Request, Response } from 'express'
import { logger } from './logger.js'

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

/** Enough of a failed statement to find it; a bulk insert's placeholders run to thousands. */
const MAX_LOGGED_SQL = 500

/**
 * drizzle wraps every driver error in one whose message is
 * `Failed query: <sql>\nparams: <values>`, and the values are whatever the
 * statement was given: a password hash, a username, someone's feedback. The SQL
 * holds only placeholders, so it stays and everything from `params:` on goes.
 * Matched on the text as well as the shape, because an error rethrown as a
 * string or inside another message keeps the text and loses the shape.
 */
function withoutQueryParams(message: string): string {
  const start = message.indexOf('Failed query: ')
  if (start === -1) return message
  const params = message.indexOf('\nparams:', start)
  const sql = params === -1 ? message : message.slice(0, params)
  return sql.length > MAX_LOGGED_SQL ? `${sql.slice(0, MAX_LOGGED_SQL)}…` : sql
}

/**
 * Postgres's class 22, "data exception". Its messages quote the value that was
 * refused (`invalid input syntax for type uuid: "…"`), so only the code is
 * logged. The other classes name columns and constraints, not values.
 */
function quotesItsValue(code: unknown): boolean {
  return typeof code === 'string' && /^22[0-9A-Z]{3}$/.test(code)
}

/**
 * Turn an unknown throwable into a single readable log line.
 *
 * `String(err)` is not enough: database drivers routinely reject with plain
 * objects rather than `Error` instances, and those stringify to the useless
 * `[object Object]` — which is exactly what a wrong connection string produced.
 *
 * Only known-safe fields are read, and the object is never serialised wholesale.
 * Driver errors can carry the client config, connection string included, so
 * `JSON.stringify(err)` would put credentials in the log — the one thing the
 * logging rules forbid outright. **A message is not safe by itself either**:
 * see `withoutQueryParams` and `quotesItsValue`.
 */
export function describeError(err: unknown, depth = 0): string {
  if (typeof err === 'string') return withoutQueryParams(err)
  if (err === null || err === undefined) return String(err)

  // Cause chains can be cyclic (err.cause === err), and a deep one adds noise
  // long before it adds information.
  if (depth > 3) return '…'

  if (typeof err === 'object') {
    const parts: string[] = []
    const source = err as {
      name?: unknown
      message?: unknown
      code?: unknown
      errno?: unknown
      syscall?: unknown
      errors?: unknown
      cause?: unknown
    }

    if (quotesItsValue(source.code)) {
      parts.push('the database refused a value')
    } else if (typeof source.message === 'string' && source.message !== '') {
      parts.push(withoutQueryParams(source.message))
    } else if (typeof source.name === 'string' && source.name !== '') {
      parts.push(source.name)
    }

    for (const key of ['code', 'errno', 'syscall'] as const) {
      const value = source[key]
      if (typeof value === 'string' || typeof value === 'number') {
        parts.push(`${key}=${String(value)}`)
      }
    }

    // AggregateError and Neon's multi-attempt failures nest the real reason.
    if (Array.isArray(source.errors) && source.errors.length > 0) {
      const nested = source.errors.slice(0, 3).map((e: unknown) => describeError(e, depth + 1))
      parts.push(`errors=[${nested.join('; ')}]`)
    } else if (source.cause !== undefined && source.cause !== null) {
      parts.push(`cause=${describeError(source.cause, depth + 1)}`)
    }

    if (parts.length > 0) return parts.join(' ')

    // Nothing recognisable. Name the shape rather than dumping it.
    const ctor = (err as { constructor?: { name?: unknown } }).constructor?.name
    return typeof ctor === 'string' && ctor !== 'Object'
      ? `unrecognised error of type ${ctor}`
      : `unrecognised error with keys [${Object.keys(err).join(', ')}]`
  }

  return String(err)
}

// Log the real error server-side; never echo driver/internal messages to clients.
export function sendServerError(res: Response, err: unknown, route: string): void {
  logger.error({ route, err: describeError(err) }, 'route handler failed')
  res.status(500).json({ data: null, error: 'Internal server error', status: 500 })
}
