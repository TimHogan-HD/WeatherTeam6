import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { users } from '../../db/schema.js'
import { logger } from '../logger.js'

/** Postgres's `undefined_column`. */
const UNDEFINED_COLUMN = '42703'

function isUndefinedColumn(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const code = (err as { code?: unknown }).code
  const cause = (err as { cause?: unknown }).cause
  return code === UNDEFINED_COLUMN || (cause !== undefined && isUndefinedColumn(cause))
}

/**
 * The user's current `token_version`, or null when there is no such user.
 *
 * `requireApiAuth` calls this on every session request, so a token whose
 * version is behind the row (a passphrase reset) or whose user is gone is
 * refused. One primary-key read; there is no cache, because a cache is a
 * window in which a revoked session still works.
 *
 * **Deploy order.** Production migrations are applied by hand, and the API
 * deploys on merge. Until `0053_token_version` is applied the column does not
 * exist, and without this fallback every signed-in request would be a 500.
 * So that one error reads every user as version 0, which is what every token
 * carries until the column exists, and the user-exists check still holds.
 * Every other database error propagates, and the gate answers 500.
 */
export async function tokenVersionOf(userId: string): Promise<number | null> {
  try {
    const rows = await db
      .select({ v: users.token_version })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
    return rows[0]?.v ?? null
  } catch (err) {
    if (!isUndefinedColumn(err)) throw err
    logger.warn('[auth] users.token_version is missing: apply migration 0053; reading every session as version 0')
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1)
    return rows.length === 0 ? null : 0
  }
}
