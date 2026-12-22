import { createHash } from 'node:crypto'
import { and, count, eq, gt, lt } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { loginAttempts } from '../../db/schema.js'
import { findLogin } from './credentials.js'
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
 * **A session can mint device tokens, so the lanes together have a ceiling**
 * (`DEVICE_ATTEMPT_CEILING`). Without it a stolen session bought ten more
 * guesses a second, for the passphrase that outlives the session. A device
 * token also carries its user's `token_version`, so a passphrase reset ends
 * every lane opened before it: such a client counts under the username until
 * it signs in again. A token minted before versions existed reads as 0.
 *
 * Judgement calls, not measurements: ten tries covers a few typos with room to
 * spare, and fifteen minutes makes a dictionary of even a thousand words take
 * a day per username.
 */
export const LOGIN_ATTEMPT_LIMIT = 10
export const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000
/** Attempts per window across all of one account's device lanes. Five phones' worth of typos. */
export const DEVICE_ATTEMPT_CEILING = 50

/** Exported for `check:auth`'s cleanup; nothing else reads a key. */
export function keyFor(username: string): string {
  return createHash('sha256').update(`login:${username.trim().toLowerCase()}`).digest('hex')
}

/** The count a device token's attempts go under. Exported for `check:auth`'s cleanup. */
export function deviceLaneKey(deviceToken: string): string {
  return createHash('sha256').update(`device:${deviceToken}`).digest('hex')
}

/** The count all of one account's device lanes share. Exported for `check:auth`. */
export function deviceCeilingKey(username: string): string {
  return createHash('sha256').update(`devices:${username.trim().toLowerCase()}`).digest('hex')
}

/** A device token for `username` at its current `token_version`, issued on every successful sign-in. */
export function mintDeviceToken(username: string, version: number, secret: string, nowMs: number = Date.now()): string {
  return signToken(
    { sub: keyFor(username), exp: Math.floor(nowMs / 1000) + DEVICE_TOKEN_TTL_SECONDS, ver: version },
    deviceKeyFrom(secret),
  )
}

/** Which count an attempt goes under, and the ceiling it shares with other lanes, if any. */
export type AttemptLane = { key: string; ceilingKey: string | null }

/**
 * The device token's own lane when it is one we signed, unexpired, for this
 * same username and its current version; otherwise the username's. A device
 * token for another name, a forged one, one from before a reset or garbage
 * silently falls back to the username's count, so presenting one can never
 * widen the cap. `versionOf` is asked only about a token that is otherwise good.
 */
export async function attemptLaneFor(
  username: string,
  deviceToken: string | null,
  secret: string,
  versionOf: (username: string) => Promise<number | null> = currentVersion,
): Promise<AttemptLane> {
  if (deviceToken !== null) {
    const result = verifyToken(deviceToken, deviceKeyFrom(secret))
    if (
      result.ok &&
      result.claims.sub === keyFor(username) &&
      result.claims.ver === (await versionOf(username))
    ) {
      return { key: deviceLaneKey(deviceToken), ceilingKey: deviceCeilingKey(username) }
    }
  }
  return { key: keyFor(username), ceilingKey: null }
}

async function currentVersion(username: string): Promise<number | null> {
  return (await findLogin(username))?.tokenVersion ?? null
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
 *
 * An attempt on a device lane needs room under the ceiling too. That is read
 * first, so a flood of fresh device tokens adds no rows either, and counted
 * last, so one client stuck on a full lane does not use up the others' share.
 */
export async function admitLoginAttempt(lane: AttemptLane, now: Date = new Date()): Promise<boolean> {
  if (lane.ceilingKey !== null) {
    const since = new Date(now.getTime() - LOGIN_ATTEMPT_WINDOW_MS)
    if ((await attemptsSince(lane.ceilingKey, since)) >= DEVICE_ATTEMPT_CEILING) return false
  }
  if (!(await admitUnder(lane.key, LOGIN_ATTEMPT_LIMIT, now))) return false
  return lane.ceilingKey === null || (await admitUnder(lane.ceilingKey, DEVICE_ATTEMPT_CEILING, now))
}

async function admitUnder(key: string, limit: number, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - LOGIN_ATTEMPT_WINDOW_MS)
  if ((await attemptsSince(key, since)) >= limit) return false

  await db.insert(loginAttempts).values({ key_hash: key, attempted_at: now })
  // Rows past the window decide nothing; dropping them here keeps the table to
  // one window's worth without a cron.
  await db.delete(loginAttempts).where(lt(loginAttempts.attempted_at, since))
  return (await attemptsSince(key, since)) <= limit
}

/**
 * A correct passphrase clears the count it was made under, so typos before it
 * are forgiven. A sign-in on the device lane leaves the username's count alone,
 * so it does not hand a stranger a fresh set of guesses, and leaves the device
 * ceiling alone for the same reason: it runs out with its window.
 */
export async function clearLoginAttempts(lane: AttemptLane): Promise<void> {
  await db.delete(loginAttempts).where(eq(loginAttempts.key_hash, lane.key))
}
