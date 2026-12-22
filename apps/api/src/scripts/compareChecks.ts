/**
 * **Does the score agree with what climbers found?** Each forecast check beside
 * the Crag A score the app showed for that hour.
 *
 *   $env:DATABASE_URL = "<Neon pooled connection string>"
 *   npm run compare:checks --workspace=apps/api
 *
 * Read-only: `loadChecks` runs in a `READ ONLY` transaction, so Postgres refuses
 * a write. It reads `feedback`, resolved rows too, and prints how many checks
 * could be compared first, then the scores by rock seen, verdict and grip.
 *
 * **The score is the one saved with the check** (`app_readings`), because stored
 * weather is pruned after two days and the hour cannot be scored again. A check
 * with no saved score is left out and counted, never read as 0.
 *
 * **Caveats, before reading any number.**
 * - It is the worst hour of the time climbed, on that climber's own temperature
 *   range, from the model as it stood that day. Older rows are older models.
 * - The climber sees the app's reading on the form before answering whether it
 *   matched, so that answer leans towards "Matched". The rock seen is better evidence.
 * - People climb when the score is high, so low scores are under-sampled.
 * - A handful of climbers at a few crags. Read `n` before the median beside it,
 *   and change no scoring on a group of a few checks.
 *
 * `check:compare-checks` runs this against seeded rows. console rather than the
 * logger is deliberate: this is an operator-facing CLI.
 */
import { pathToFileURL } from 'node:url'
import { asc, eq } from 'drizzle-orm'
import type { db as Database } from '../db/index.js'
import { feedback } from '../db/schema.js'
import { toFeedback } from '../lib/feedback/feedbackRow.js'
import { compareChecks, reportLines, type StoredCheck } from './checkScores.js'

export async function loadChecks(db: typeof Database): Promise<StoredCheck[]> {
  const rows = await db.transaction(
    (tx) => tx.select().from(feedback).where(eq(feedback.kind, 'forecast')).orderBy(asc(feedback.observed_at)),
    { accessMode: 'read only' },
  )
  return rows.map((r) => ({ ...toFeedback(r), lat: r.lat, lon: r.lon }))
}

async function main(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error('\nMissing DATABASE_URL — the Neon pooled connection string (Neon dashboard > project > Connect).\n')
    process.exit(2)
  }
  const { db, pool } = await import('../db/index.js')
  try {
    console.log(`\n${reportLines(compareChecks(await loadChecks(db))).join('\n')}\n`)
  } finally {
    await pool.end()
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
