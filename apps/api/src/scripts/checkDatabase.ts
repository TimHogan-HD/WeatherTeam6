/**
 * The database a `check:*` script may write to: a local throwaway, or
 * production when the person running it says so by name.
 *
 * Every check creates and deletes rows, and a cloud session's `DATABASE_URL` is
 * production, so `npm run check:auth` typed there ran against the owner's and
 * their friends' data with nothing in the way (owner, 2026-12-22). The opt-in is
 * an environment variable and not a flag: `.claude/settings.json` lets a session
 * run `npm run check:*` unprompted, flags included.
 */

import { useLocalPostgresProxy } from './localPostgres.js'

export const PRODUCTION_OPT_IN = 'CHECK_DATABASE'

export type DatabaseVerdict = { ok: true; production: boolean } | { ok: false; reason: string }

/**
 * Local is a loopback address, or a name with no dot in it (`localhost`, or
 * CI's service name `postgres`), which no public host has. Anything else,
 * an unreadable URL included, is treated as production.
 */
export function isLocalDatabase(url: string): boolean {
  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return false
  }
  return host !== '' && (/^[a-z0-9_-]+$/i.test(host) || /^127\.\d+\.\d+\.\d+$/.test(host) || host === '[::1]')
}

export function databaseVerdict(env: Readonly<Record<string, string | undefined>>): DatabaseVerdict {
  const url = env['DATABASE_URL']
  if (!url) return { ok: false, reason: 'DATABASE_URL is not set. Set it in the shell, not in a .env file.' }
  if (isLocalDatabase(url)) return { ok: true, production: false }
  if (env[PRODUCTION_OPT_IN] === 'production') return { ok: true, production: true }
  return {
    ok: false,
    reason:
      'DATABASE_URL is not a local database, so this is taken to be production, and a check writes rows.\n' +
      'Start a local one with `npm run db:local` from apps/api and set the two variables it prints,\n' +
      `or set ${PRODUCTION_OPT_IN}=production for this one command if production is what you mean.`,
  }
}

/**
 * Call first, before anything imports `../db/index.js`. Exits 2 when refused, never
 * printing the URL; otherwise points the driver at the local proxy, when one is named.
 */
export async function requireCheckDatabase(): Promise<void> {
  const verdict = databaseVerdict(process.env)
  if (!verdict.ok) {
    console.error(`\n${verdict.reason}\n`)
    process.exit(2)
  }
  if (verdict.production) console.log(`\n!! Running against PRODUCTION (${PRODUCTION_OPT_IN}=production)\n`)
  await useLocalPostgresProxy()
}
