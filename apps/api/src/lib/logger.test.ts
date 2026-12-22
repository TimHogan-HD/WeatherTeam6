import { DrizzleQueryError } from 'drizzle-orm'
import pino from 'pino'
import { describe, expect, it } from 'vitest'
import { describeError } from './describeError.js'
import { logger } from './logger.js'

/** One line as the app's own logger would write it, options and all. */
function lineFor(err: unknown): string {
  const lines: string[] = []
  const options = { level: 'info', serializers: (logger as unknown as Record<symbol, never>)[pino.symbols.serializersSym] }
  pino(options, { write: (line: string) => lines.push(line) }).warn({ err }, 'failed')
  return lines.join('')
}

describe('logger', () => {
  it("drops a failed query's values when a call site logs the message or the error itself", () => {
    const err = new DrizzleQueryError('insert into t values ($1)', ['marker-value'], new Error('disk full'))
    for (const logged of [err.message, err]) {
      expect(lineFor(logged)).toContain('insert into t')
      expect(lineFor(logged)).not.toContain('marker-value')
    }
  })

  it('keeps the cause of a long failed query that the call site already described', () => {
    const sql = `insert into t values (${'$1, '.repeat(400)})`
    const err = new DrizzleQueryError(sql, ['marker-value'], new Error('disk full'))
    expect(lineFor(describeError(err))).toContain('cause=disk full')
    expect(lineFor(describeError(err))).not.toContain('marker-value')
  })
})
