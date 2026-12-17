/**
 * Who has been using the app (owner, 2026-12-08; `docs/usage-log.md`): every
 * account with when it joined, when it last opened a screen, on how many
 * Central days in the window, and what it has saved. Last seen and active days
 * come from `account_days`, filled since 2026-12-08 by `POST /usage` and
 * paused since 2026-12-17 (`ACCOUNT_DAYS_PAUSED_SINCE`); which
 * screens anyone opened stays anonymous (`npm run usage`).
 *
 * Usage, from `apps/api`:
 *   npm run users             active days over the last 30 days
 *   npm run users -- 7        the last 7 days
 *
 * Read-only. console rather than the logger is deliberate — the output is the result.
 */
import { ACCOUNT_DAYS_PAUSED_SINCE, ACCOUNT_DAYS_SINCE, agoLabel, summarizeAccounts } from '../lib/usage/accounts.js'

/** `YYYY-MM-DD` of `at` on a Central calendar, matching how `account_days.day` is written. */
function centralDay(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

async function run(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error('\nMissing DATABASE_URL — the Neon pooled connection string.\n')
    process.exit(2)
  }
  const args = process.argv.slice(2)
  const days = args[0] === undefined ? 30 : Number(args[0])
  if (!Number.isInteger(days) || days < 1 || args.length > 1) {
    console.error('\nUsage: npm run users [-- <days>]\n')
    process.exit(2)
  }

  const { count } = await import('drizzle-orm')
  const { db, pool } = await import('../db/index.js')
  const { accountDays, feedback, locations, users } = await import('../db/schema.js')

  try {
    const now = new Date()
    const [userRows, dayRows, cragRows, feedbackRows] = await Promise.all([
      db.select({ id: users.id, username: users.username, created_at: users.created_at }).from(users),
      db.select().from(accountDays),
      db.select({ user_id: locations.user_id, n: count() }).from(locations).groupBy(locations.user_id),
      db.select({ user_id: feedback.user_id, n: count() }).from(feedback).groupBy(feedback.user_id),
    ])
    const lines = summarizeAccounts({
      users: userRows,
      days: dayRows,
      crags: new Map(cragRows.map((r) => [r.user_id, r.n])),
      feedback: new Map(feedbackRows.map((r) => [r.user_id, r.n])),
      windowStart: centralDay(new Date(now.getTime() - (days - 1) * 86_400_000)),
    })

    const recorded =
      ACCOUNT_DAYS_PAUSED_SINCE === null
        ? `recorded since ${ACCOUNT_DAYS_SINCE}`
        : `recorded from ${ACCOUNT_DAYS_SINCE} until ${ACCOUNT_DAYS_PAUSED_SINCE}, when the app's reports were paused; nothing after that is counted`
    console.log(`\n${lines.length} accounts. Last seen and active days are ${recorded}; "—" is not seen in that span.\n`)
    console.log(
      `  ${'account'.padEnd(20)} ${'joined'.padEnd(10)}  ${'last seen'.padEnd(12)} ${`days/${days}`.padStart(8)} ${'crags'.padStart(6)} ${'feedback'.padStart(9)}`,
    )
    for (const l of lines) {
      console.log(
        `  ${l.username.padEnd(20)} ${centralDay(l.joined)}  ${agoLabel(l.lastSeen, now).padEnd(12)} ${String(l.activeDays).padStart(8)} ${String(l.crags).padStart(6)} ${String(l.feedback).padStart(9)}`,
      )
    }
    console.log('')
  } finally {
    await pool.end()
  }
}

run().catch(async (err: unknown) => {
  const { describeError } = await import('../lib/http.js')
  console.error(describeError(err))
  process.exit(1)
})
