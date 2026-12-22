/**
 * Acceptance check for `compare:checks`, on rows it seeds.
 *
 * Usage, from `apps/api`:
 *   $env:DATABASE_URL = "<Neon pooled connection string>"
 *   npm run check:compare-checks
 *
 * Why a script: the arithmetic is unit-tested in `checkScores.test.ts`, but the
 * jsonb snapshot coming back out of Postgres, a check whose crag was deleted, and
 * the read-only transaction only exist against a database.
 *
 * Makes no upstream calls. Writes feedback rows under the prefix below, reads
 * back only those, and deletes them in a `finally`.
 * console rather than the logger is deliberate: the output is the result.
 */
import type { FeedbackAppReadings } from '@weatherteam6/types'

const PREFIX = 'ZZ compare-checks'
const HOUR = 3_600_000

let passed = 0
let failed = 0

function check(label: string, ok: boolean, detail = ''): void {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === '' ? '' : ` — ${detail}`}`)
}

async function run(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error('\nMissing DATABASE_URL — the Neon pooled connection string (Neon dashboard > project > Connect).\n')
    process.exit(2)
  }
  const { inArray, sql } = await import('drizzle-orm')
  const { db, pool } = await import('../db/index.js')
  const { feedback, users } = await import('../db/schema.js')
  const { loadChecks } = await import('./compareChecks.js')
  const { compareChecks, reportLines } = await import('./checkScores.js')

  const ids: string[] = []
  try {
    const user = (await db.select({ id: users.id }).from(users).limit(1))[0]
    if (user === undefined) throw new Error('No users in the database: run db:seed first')

    // Mid-morning at Red Wing. A fixed summer date, never one counted back from today: the
    // "hour in doubt" row is saved a day later by the clock, and a clock change between the
    // two would move it an hour and turn CI red for a day.
    const noon = Date.parse('2026-07-15T14:00:00Z')
    const reading = (score: string | null, atMs = noon): FeedbackAppReadings => ({
      valid_at: new Date(atMs).toISOString(),
      model: 'gfs_seamless',
      fields: [{ label: 'Dryness', value: 'Dry' }, ...(score === null ? [] : [{ label: 'Score', value: score }])],
    })
    const row = (name: string, over: Partial<typeof feedback.$inferInsert>): typeof feedback.$inferInsert => ({
      user_id: user.id,
      kind: 'forecast',
      // No location_id: what a check looks like once its crag is deleted.
      location_name: `${PREFIX} ${name}`,
      lat: 44.569,
      lon: -92.522,
      observed_at: new Date(noon),
      observed_conditions: 'dry',
      verdict: 'matched',
      app_readings: reading('90'),
      created_at: new Date(noon + 4 * HOUR),
      ...over,
    })
    const inserted = await db
      .insert(feedback)
      .values([
        row('dry', {}),
        row('wet', { observed_conditions: 'wet', verdict: 'missed', app_readings: reading('70'), resolved_at: new Date() }),
        row('zero', { observed_conditions: 'wet', app_readings: reading('0') }),
        row('quick', { quick: true, verdict: null, observed_conditions: 'icy', app_readings: reading('40') }),
        row('no reading', { app_readings: null }),
        row('no score', { app_readings: reading(null) }),
        row('hour in doubt', { created_at: new Date(noon + 24 * HOUR + 6 * 60_000) }),
        row('other hour', { app_readings: reading('88', noon + 5 * HOUR) }),
      ])
      .returning({ id: feedback.id })
    ids.push(...inserted.map((r) => r.id))

    const mine = (await loadChecks(db)).filter((c) => ids.includes(c.id))
    const result = compareChecks(mine)
    console.log(`\n${reportLines(result).join('\n')}\n`)

    check('every seeded check is read, resolved and detached ones too', mine.length === ids.length && result.total === ids.length, `${mine.length} of ${ids.length}`)
    const scores = result.compared.map((c) => c.score).sort((a, b) => a - b)
    check('only the four with a score for their hour are compared', JSON.stringify(scores) === '[0,40,70,90]', JSON.stringify(scores))
    check(
      'the others are left out, each under its own reason',
      JSON.stringify(result.excluded) === JSON.stringify({ hour_in_doubt: 1, no_reading: 1, no_score: 1, other_hour: 1 }),
      JSON.stringify(result.excluded),
    )
    check('the report leads with the sample size', reportLines(result)[0] === '4 of 8 forecast checks have a score for their hour.')

    // The guard itself: the same kind of transaction must refuse a write.
    const refused = await db
      .transaction((tx) => tx.update(feedback).set({ message: sql`${feedback.message}` }).where(inArray(feedback.id, ids)), { accessMode: 'read only' })
      .then(() => 'it was allowed', (err: unknown) => {
        const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : String(err)
        return cause
      })
    check('a read-only transaction refuses a write', /read-only transaction/.test(refused), refused)
  } catch (err) {
    failed++
    console.log(`  FAIL  ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    if (ids.length > 0) {
      const gone = await db.delete(feedback).where(inArray(feedback.id, ids)).returning({ id: feedback.id }).catch(() => [])
      if (gone.length !== ids.length) {
        failed++
        console.log(`  COULD NOT CLEAN UP ${ids.length - gone.length} feedback row(s) — location_name starts "${PREFIX}"`)
      }
    }
    await pool.end()
  }
  console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILURES'} — ${passed} passed, ${failed} failed\n`)
  process.exit(failed === 0 ? 0 : 1)
}

run().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
