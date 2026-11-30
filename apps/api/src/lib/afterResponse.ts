import { describeError } from './http.js'
import { logger } from './logger.js'

/**
 * Keep a promise running after the response has gone out.
 *
 * On Vercel a function is frozen once it has answered, unless the work is
 * handed to the request context's `waitUntil`; it then runs on, inside the
 * same `maxDuration` (60 s), on the same instance. This reads that context the
 * way `@vercel/functions`' `waitUntil` does (`Symbol.for('@vercel/request-context')`).
 * **The package is not a dependency on purpose:** its entry pulled ~580 KB into
 * the 4.9 MB bundle, parsed on every cold start (#598), for these lines.
 *
 * Off Vercel (a local server, a script) there is no context and the process
 * stays alive anyway, so the work simply carries on. On Vercel a missing
 * context would freeze the work, and that is logged rather than assumed away.
 */
export function afterResponse(work: Promise<unknown>, label: string): void {
  const guarded = work.catch((err: unknown) => {
    logger.error({ err: describeError(err) }, `${label} failed after the response`)
  })
  const context = (
    globalThis as {
      [key: symbol]: { get?: () => { waitUntil?: (p: Promise<unknown>) => void } } | undefined
    }
  )[Symbol.for('@vercel/request-context')]?.get?.()
  if (context?.waitUntil) {
    context.waitUntil(guarded)
    return
  }
  if (process.env.VERCEL) {
    logger.warn(`${label}: no request context, so the work may stop when the response ends`)
  }
}
