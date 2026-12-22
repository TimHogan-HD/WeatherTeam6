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
  // Already described, by a call site before the logger's own pass: cutting it
  // again would take off the cause that follows the SQL.
  if (params === -1) return message
  const sql = message.slice(0, params)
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
