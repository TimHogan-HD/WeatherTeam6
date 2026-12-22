import { and, inArray, isNotNull } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { users } from '../../db/schema.js'
import { dummyPasswordHash, verifyPassword } from './password.js'

export type StoredLogin = { id: string; username: string; passwordHash: string; tokenVersion: number }

/**
 * The account a typed username names, or null.
 *
 * Every new username is lowercase (`USERNAME_PATTERN`), so what was typed is
 * lowercased: `TIM` signs in as `tim`. **An exact match wins**, so an account
 * `user:add` made with capitals, before it enforced the pattern, still opens.
 *
 * Rows with a null `username` or `password_hash` are excluded in the query: see
 * `authenticateUser`.
 */
export async function findLogin(username: string): Promise<StoredLogin | null> {
  const typed = username.trim()
  if (typed === '') return null
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      passwordHash: users.password_hash,
      tokenVersion: users.token_version,
    })
    .from(users)
    .where(
      and(
        inArray(users.username, [typed, typed.toLowerCase()]),
        isNotNull(users.username),
        isNotNull(users.password_hash),
      ),
    )
  const row = rows.find((r) => r.username === typed) ?? rows[0]
  if (row === undefined || row.username === null || row.passwordHash === null) return null
  return { id: row.id, username: row.username, passwordHash: row.passwordHash, tokenVersion: row.tokenVersion }
}

/**
 * Username + passphrase → a user id, or null.
 *
 * The one place the "both columns present" rule from `db/schema.ts` is enforced.
 * `username` and `password_hash` are nullable so the seeded owner row needed no
 * backfill, which means **a row with either one null must not be able to log
 * in** — enforced in `findLogin`'s query with `isNotNull`, not left to a `!== null` check
 * a later edit could drop.
 *
 * A miss and a wrong passphrase are indistinguishable from the outside, in the
 * return value *and in the time taken*: an unknown username is verified against
 * `dummyPasswordHash()` so it pays the same scrypt cost. Without that, the
 * difference between "no such user" and "wrong passphrase" is tens of
 * milliseconds and reads as a username oracle over the network.
 */
export async function authenticateUser(
  username: string,
  passphrase: string,
): Promise<string | null> {
  const row = await findLogin(username)
  // The fallback keeps the work constant for a miss.
  const stored = row?.passwordHash ?? (await dummyPasswordHash())

  const ok = await verifyPassword(passphrase, stored)
  if (!ok || row === null) return null
  return row.id
}
