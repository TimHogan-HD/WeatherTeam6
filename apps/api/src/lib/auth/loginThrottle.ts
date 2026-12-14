import { createHash } from 'node:crypto'
import { and, count, eq, gt, lt } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { loginAttempts } from '../../db/schema.js'
import { DEVICE_TOKEN_TTL_SECONDS, deviceKeyFrom, signToken, verifyToken } from './token.js'

/**
 * A cap on sign-in attempts per username, so a passphrase cannot be guessed at
 * scrypt's pace forever. Postgres is the counter store: there is no Redis.
 *
 * Per username, not per address: the web app reaches the API through Vercel's
 * rewrite, so every reader can arrive from the same address and a per-address
 * cap would lock everyone out at once.
 *
 * **A device that has signed in before has its own lane** (the device-cookie
 * pattern, OWASP's "Slow Down Online Guessing Attacks with Device Cookies").
 * A successful sign-in hands the client a device token bound to the username;
 * a later attempt that presents it is counted under the token, not the
 * username. So a stranger guessing at "tim" fills the username's count and
 * locks out only other strangers, while Tim's phone signs in on its own count.
 * A stolen device token buys one more lane of the same size, nothing else.
 *
 * Judgement calls, not measurements: ten tries covers a few typos with room to
 * spare, and fifteen minutes makes a dictionary of even a thousand words take
 * a day per username.
 */
export const LOGIN_ATTEMPT_LIMIT = 10
export const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000

/** Exported for `check:auth`'s cleanup; nothing else reads a key. */
export function keyFor(username: string): string {
  return createHash('sha256').update(`login:${username.trim().toLowerCase()}`).digest('hex')
}

/** The count a device token's attempts go under. Exported for `check:auth`'s cleanup. */
export function deviceLaneKey(deviceToken: string): string {
  return createHash('sha256').update(`device:${deviceToken}`).digest('hex')
}

/** A device token for `username`, issued on every successful sign-in. */
export function mintDeviceToken(username: string, secret: string, nowMs: number = Date.now()): string {
  return signToken(
    { sub: keyFor(username), exp: Math.floor(nowMs / 1000) + DEVICE_TOKEN_TTL_SECONDS },
    deviceKeyFrom(secret),
  )
}

/**
 * Which count this attempt goes under: the device token's when it is one we
 * signed, unexpired, for this same username; otherwise the username's. A
 * device token for another name, a forged one or garbage silently falls back
 * to the username's count, so presenting one can never widen the cap.
 */
export function attemptKeyFor(username: string, deviceToken: string | null, secret: string): string {
  if (deviceToken !== null) {
    const result = verifyToken(deviceToken, deviceKeyFrom(secret))
    if (result.ok && result.claims.sub === keyFor(username)) return deviceLaneKey(deviceToken)
  }
  return keyFor(username)
}

async function attemptsSince(key: string, since: Date): Promise<number> {
  const rows = await db
    .select({ n: count() })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.key_hash, key), gt(loginAttempts.attempted_at, since)))
  return rows[0]?.n ?? 0
}

/**
 * Records this attempt and says whether it may go ahead. Called before the
 * passphrase is checked, so a burst fired in parallel is counted as it lands
 * rather than after each scrypt finishes: every request inserts, then counts
 * what is there, and any that sees more than the limit is refused.
 *
 * A username already at the limit is refused without inserting, so a flood of
 * refused requests adds no rows.
 */
export async function admitLoginAttempt(key: string, now: Date = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - LOGIN_ATTEMPT_WINDOW_MS)
  if ((await attemptsSince(key, since)) >= LOGIN_ATTEMPT_LIMIT) return false

  await db.insert(loginAttempts).values({ key_hash: key, attempted_at: now })
  // Rows past the window decide nothing; dropping them here keeps the table to
  // one window's worth without a cron.
  await db.delete(loginAttempts).where(lt(loginAttempts.attempted_at, since))
  return (await attemptsSince(key, since)) <= LOGIN_ATTEMPT_LIMIT
}

/**
 * A correct passphrase clears the count it was made under, so typos before it
 * are forgiven. A sign-in on the device lane leaves the username's count alone,
 * so it does not hand a stranger a fresh set of guesses.
 */
export async function clearLoginAttempts(key: string): Promise<void> {
  await db.delete(loginAttempts).where(eq(loginAttempts.key_hash, key))
}
