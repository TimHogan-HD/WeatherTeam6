/**
 * Refuse to build the API when its database lacks a migration it was written for.
 *
 *   npm run migrations:applied
 *
 * Vercel runs this first in `buildCommand` (`vercel.json`), with the target's own
 * `DATABASE_URL`. A failed build leaves the version before it live, which is the
 * point: until 2026-12-22 nothing compared the two, so code that reads a new
 * column could go live before the column existed (audit DB-02, owner decision 14).
 * To clear it: `npm run db:migrate`, then Redeploy, or merge the next change.
 *
 * It reads one row and writes nothing. "Could not ask" fails as well, after a few
 * tries, since a build that passes unasked is no gate. A failure prints an error's
 * code or name only: a driver's message can carry the connection string, and
 * Vercel keeps build logs.
 */

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lastAppliedMigration, pendingMigrations, readJournal } from '../lib/db/pendingMigrations.js'
import { useLocalPostgresProxy } from './localPostgres.js'

const ATTEMPTS = 3
const ATTEMPT_TIMEOUT_MS = 15_000
const RETRY_AFTER_MS = 3_000

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** What went wrong, without the message. */
function errorCode(err: unknown): string {
  const { code, name } = (err ?? {}) as { code?: unknown; name?: unknown }
  return typeof code === 'string' ? code : typeof name === 'string' ? name : 'unknown error'
}

async function run(): Promise<number> {
  if (!process.env['DATABASE_URL']) {
    console.error('migrations: DATABASE_URL is not set for this build, so the database could not be checked.')
    return 1
  }
  await useLocalPostgresProxy()
  const { pool } = await import('../db/index.js')
  const entries = readJournal(resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle'))

  for (let attempt = 1; ; attempt++) {
    try {
      const timeout = wait(ATTEMPT_TIMEOUT_MS).then(() => Promise.reject(Object.assign(new Error(), { code: 'timed out' })))
      const lastApplied = await Promise.race([lastAppliedMigration((sql) => pool.query(sql)), timeout])
      const pending = pendingMigrations(entries, lastApplied)
      if (pending.length === 0) {
        console.log(`migrations: all ${entries.length} applied.`)
        return 0
      }
      console.error(`migrations: this database has not had ${pending.join(', ')}.`)
      console.error('Not building: the version before this one stays live. Run `npm run db:migrate` from apps/api, then redeploy.')
      return 1
    } catch (err) {
      console.error(`migrations: could not read the database (try ${attempt} of ${ATTEMPTS}): ${errorCode(err)}`)
      if (attempt === ATTEMPTS) return 1
      await wait(RETRY_AFTER_MS)
    }
  }
}

run().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`migrations: ${errorCode(err)}`)
    process.exit(1)
  },
)
