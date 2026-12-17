/**
 * **Who has been using the app** (owner, 2026-12-08): one line per account for
 * `npm run users`, from `account_days` (written by `POST /usage`) beside what
 * each account has saved. Pure, so the report's arithmetic is tested without
 * a database.
 */

/** When `account_days` started filling: an account with no day since then reads as unknown, not idle. */
export const ACCOUNT_DAYS_SINCE = '2026-12-08'

/**
 * When the app stopped reporting (owner, 2026-12-17: paused for the off-season,
 * `PAUSED` in `apps/miniapp/src/lib/usage.ts`), so a last seen before it is not
 * read as someone gone quiet. Set back to null when reporting resumes.
 */
export const ACCOUNT_DAYS_PAUSED_SINCE: string | null = '2026-12-17'

export type AccountInput = { id: string; username: string | null; created_at: Date }
export type AccountDayInput = { user_id: string; day: string; last_seen_at: Date }

export type AccountLine = {
  username: string
  joined: Date
  /** Null when the account has opened no screen since `ACCOUNT_DAYS_SINCE`. */
  lastSeen: Date | null
  /** Central days with at least one screen opened, inside the window. */
  activeDays: number
  crags: number
  feedback: number
}

/**
 * Every account, most recently seen first; accounts never seen follow, newest
 * account first. `windowStart` is a `YYYY-MM-DD` Central day, compared as text.
 */
export function summarizeAccounts(input: {
  users: AccountInput[]
  days: AccountDayInput[]
  crags: Map<string, number>
  feedback: Map<string, number>
  windowStart: string
}): AccountLine[] {
  const lines = input.users.map((u): AccountLine => {
    const mine = input.days.filter((d) => d.user_id === u.id)
    const lastSeen = mine.reduce<Date | null>((best, d) => (best === null || d.last_seen_at > best ? d.last_seen_at : best), null)
    return {
      username: u.username ?? '(no username)',
      joined: u.created_at,
      lastSeen,
      activeDays: mine.filter((d) => d.day >= input.windowStart).length,
      crags: input.crags.get(u.id) ?? 0,
      feedback: input.feedback.get(u.id) ?? 0,
    }
  })
  return lines.sort((a, b) => {
    if (a.lastSeen !== null && b.lastSeen !== null) return b.lastSeen.getTime() - a.lastSeen.getTime()
    if (a.lastSeen !== null) return -1
    if (b.lastSeen !== null) return 1
    return b.joined.getTime() - a.joined.getTime()
  })
}

/** "3 h ago", "2 d ago"; never a future time, which would be a clock fault. */
export function agoLabel(at: Date | null, now: Date): string {
  if (at === null) return '—'
  const ms = Math.max(0, now.getTime() - at.getTime())
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.floor(hours / 24)} d ago`
}
