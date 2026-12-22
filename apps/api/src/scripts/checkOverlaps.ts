/**
 * Acceptance check for writes that meet on one trip or one crag.
 *
 * Usage, from `apps/api`:
 *   $env:DATABASE_URL = "<Neon pooled connection string>"
 *   npm run check:overlaps
 *
 * Why a script: every rule here is a row lock, which only Postgres can show.
 * - two edits to one trip both stand (DB-03);
 * - the recorder writes no trend point for a trip that was moved, deleted or
 *   lost the crag while the weather was being fetched (DB-04);
 * - deleting a crag or a trip succeeds while something is being added to it (DB-05);
 * - an older alert check never replaces a newer one's answer (DB-06).
 * It also reads one trend point back over HTTP with the days it covered (WEB-08).
 *
 * **Nothing here is a race left to luck.** Each overlap is staged: one
 * transaction does its write and is held open, the other side starts and is
 * given `HOLD_MS` to go wrong, then the first commits.
 *
 * No upstream is called: the recorder's and the alert check's own write
 * functions are handed made-up figures, for this script's crags only.
 *
 * Rows belong to a throwaway account named with the prefix below, removed in
 * `finally`. console rather than the logger is deliberate: an operator CLI.
 */

import type { ApiResponse, TripTrend } from '@weatherteam6/types'

const PORT = 3092
const BASE = `http://127.0.0.1:${PORT}/api/v1`
const TOKEN_SECRET = 'local-acceptance-token-secret'
const PREFIX = 'zz-check-overlaps'
const STAMP = Date.now()

/** Long enough for the other side to reach the held row, on Neon too. */
const HOLD_MS = 600

const START = '2027-03-05'
const END = '2027-03-07'

let passed = 0
let failed = 0

function check(label: string, ok: boolean, detail = ''): void {
  if (ok) {
    passed++
    console.log(`  PASS  ${label}`)
  } else {
    failed++
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function run(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error('\nMissing DATABASE_URL — the Neon pooled connection string.\n')
    process.exit(2)
  }
  process.env['API_SHARED_SECRET'] = 'local-acceptance-check'
  process.env['AUTH_TOKEN_SECRET'] = TOKEN_SECRET
  process.env['LOG_LEVEL'] ??= 'warn'

  const { createApp } = await import('../index.js')
  const { db, pool } = await import('../db/index.js')
  const { users, locations, trips, tripLocations, tripDayRecords, tripRainRecords, weatherAlerts } = await import(
    '../db/schema.js'
  )
  const { updateTrip } = await import('../lib/trips/updateTrip.js')
  const { writeTripRecords } = await import('../lib/trips/recordTripDays.js')
  const { storeAlerts } = await import('../lib/alerts/checkAlerts.js')
  const { deleteLocationCascade } = await import('../lib/locations/deleteLocation.js')
  const { signToken, expiryFrom } = await import('../lib/auth/token.js')
  const { eq, inArray } = await import('drizzle-orm')

  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

  const server = createApp().listen(PORT)
  await new Promise<void>((resolve) => server.once('listening', resolve))

  let userId: string | null = null

  /** `first` writes and is held open while `second` starts; then `first` commits. */
  const overlap = async <T>(first: (tx: Tx) => Promise<unknown>, second: () => Promise<T>): Promise<PromiseSettledResult<T>> => {
    let contender: Promise<PromiseSettledResult<T>[]> | null = null
    await db.transaction(async (tx) => {
      await first(tx)
      contender = Promise.allSettled([second()])
      await new Promise((resolve) => setTimeout(resolve, HOLD_MS))
    })
    const [result] = (await contender) ?? []
    if (result === undefined) throw new Error('the second write never started')
    return result
  }
  const said = (r: PromiseSettledResult<unknown>): string =>
    r.status === 'rejected' ? (r.reason instanceof Error ? r.reason.message : String(r.reason)) : JSON.stringify(r.value)

  try {
    const [user] = await db
      .insert(users)
      .values({ username: `${PREFIX}-${STAMP}`, name: 'ZZ overlaps check' })
      .returning({ id: users.id })
    if (user === undefined) throw new Error('could not create the user')
    const owner = user.id
    userId = owner
    const token = signToken({ sub: owner, exp: expiryFrom() }, TOKEN_SECRET)

    const newCrag = async (label: string): Promise<string> => {
      const [row] = await db
        .insert(locations)
        .values({ user_id: owner, name: `${PREFIX} ${label}`, lat: '36.15192', lon: '-115.45413', is_climbing_location: true })
        .returning({ id: locations.id })
      if (row === undefined) throw new Error('could not create a crag')
      return row.id
    }
    const newTrip = async (label: string, crags: string[]): Promise<string> => {
      const [row] = await db
        .insert(trips)
        .values({ user_id: owner, name: `${PREFIX} ${label}`, start_date: START, end_date: END })
        .returning({ id: trips.id })
      if (row === undefined) throw new Error('could not create a trip')
      if (crags.length > 0) await db.insert(tripLocations).values(crags.map((location_id) => ({ trip_id: row.id, location_id })))
      return row.id
    }
    const readTrip = async (id: string) => (await db.select().from(trips).where(eq(trips.id, id)))[0]
    const deleteTrip = async (id: string): Promise<ApiResponse<null>> => {
      const res = await fetch(`${BASE}/trips/${id}`, { method: 'DELETE', headers: { Authorization: `Session ${token}` } })
      return (await res.json()) as ApiResponse<null>
    }

    const crag = await newCrag('crag')
    const other = await newCrag('other crag')

    console.log('\nTwo edits to one trip')
    const edited = await newTrip('edited', [crag])
    const rename = await overlap(
      (tx) => tx.update(trips).set({ start_date: '2027-04-01', end_date: '2027-04-03' }).where(eq(trips.id, edited)),
      () => updateTrip(owner, edited, { name: `${PREFIX} renamed` }),
    )
    const both = await readTrip(edited)
    check('a rename that overlaps a change of dates succeeds', rename.status === 'fulfilled' && rename.value.status === 'updated', said(rename))
    check('the new name stands', both?.name === `${PREFIX} renamed`, String(both?.name))
    check('and so do the new dates', both?.start_date === '2027-04-01' && both.end_date === '2027-04-03', `${both?.start_date} to ${both?.end_date}`)
    const halves = await overlap(
      (tx) => tx.update(trips).set({ start_date: '2027-04-10', end_date: '2027-04-12' }).where(eq(trips.id, edited)),
      () => updateTrip(owner, edited, { endDate: '2027-04-05' }),
    )
    check(
      'an end that the other edit has put before the start is refused, not saved',
      halves.status === 'fulfilled' && halves.value.status === 'bad_dates',
      said(halves),
    )

    console.log('\nThe recorder, with a trip changed since it read the trips')
    let firing = 0
    /** One firing's rows for `at`, as the recorder builds them, for trips it read at START to END. */
    const record = (at: string, tripIds: string[]) => {
      const recorded_at = new Date(Date.UTC(2027, 2, 1, firing++))
      const weather = { members_wet: 1, member_count: 10, members_rewet: null, rewet_member_count: null }
      return {
        recorded_at,
        write: () =>
          writeTripRecords(
            at,
            {
              days: [
                {
                  location_id: at, local_date: START, recorded_at, lead_days: 4, scored_run_fetched_at: null, score: null,
                  dryness: null, friction: null, temp_c_max: 10, temp_c_min: 0, precip_mm_mean: 1, ...weather,
                },
              ],
              trend: tripIds.map((trip_id) => ({
                trip_id, location_id: at, recorded_at, mean_mm: 1, p10_mm: 0, p90_mm: 2, member_count: 10,
                days_covered: 1, trip_days: 3, high_c_max: 10,
              })),
              outcomes: [],
            },
            tripIds.map((id) => ({ id, start: START, end: END })),
          ),
      }
    }
    const trendOf = async (id: string) => (await db.select().from(tripRainRecords).where(eq(tripRainRecords.trip_id, id))).length
    const daysAt = async (recorded_at: Date) =>
      (await db.select().from(tripDayRecords).where(eq(tripDayRecords.recorded_at, recorded_at))).filter((r) => r.location_id === crag).length

    const steady = await newTrip('steady', [crag])
    const moved = await newTrip('moved', [crag])
    const dropped = await newTrip('dropped the crag', [crag, other])
    const gone = await newTrip('deleted', [crag])
    await updateTrip(owner, moved, { startDate: '2027-03-06', endDate: '2027-03-08' })
    await updateTrip(owner, dropped, { cragIds: [other] })
    await deleteTrip(gone)
    const mixed = record(crag, [steady, moved, dropped, gone])
    const [mixedResult] = await Promise.allSettled([mixed.write()])
    check('it still writes', mixedResult?.status === 'fulfilled', mixedResult === undefined ? '' : said(mixedResult))
    check('the unchanged trip keeps its point', (await trendOf(steady)) === 1, String(await trendOf(steady)))
    check('a trip that moved, by as many days, gets none', (await trendOf(moved)) === 0, String(await trendOf(moved)))
    check('a trip that dropped the crag gets none', (await trendOf(dropped)) === 0, String(await trendOf(dropped)))
    check('the day record is written once', (await daysAt(mixed.recorded_at)) === 1)

    const trendRes = await fetch(`${BASE}/trips/${steady}/trend`, { headers: { Authorization: `Session ${token}` } })
    const trendBody = (await trendRes.json()) as ApiResponse<TripTrend[]>
    const read = trendBody.data?.[0]?.points[0]
    const oneDay = JSON.stringify({ first: START, last: START, days: 1 })
    check(
      'the trend says which days its total and its high covered',
      JSON.stringify(read?.rain_span) === oneDay && JSON.stringify(read?.high_span) === oneDay,
      JSON.stringify(read ?? trendBody.error),
    )

    const moving = await newTrip('moving', [crag])
    const duringMove = record(crag, [moving])
    const moveResult = await overlap(
      (tx) => tx.update(trips).set({ start_date: '2027-03-06', end_date: '2027-03-08' }).where(eq(trips.id, moving)),
      duringMove.write,
    )
    check('an edit still being saved is waited for', moveResult.status === 'fulfilled', said(moveResult))
    check('and the trip it moved gets no point', (await trendOf(moving)) === 0, String(await trendOf(moving)))

    const dropping = await newTrip('dropping the crag', [crag, other])
    const duringDrop = record(crag, [dropping])
    await overlap(async (tx) => {
      await tx.select().from(trips).where(eq(trips.id, dropping)).for('update')
      await tx.delete(tripLocations).where(eq(tripLocations.trip_id, dropping))
      await tx.insert(tripLocations).values({ trip_id: dropping, location_id: other })
    }, duringDrop.write)
    check('nor does a trip dropping the crag as it is written', (await trendOf(dropping)) === 0, String(await trendOf(dropping)))

    const vanished = await newCrag('vanished')
    const late = record(vanished, [])
    await deleteLocationCascade(vanished, owner)
    const [lateResult] = await Promise.allSettled([late.write()])
    check(
      'a crag deleted meanwhile records nothing, and is no failure',
      lateResult?.status === 'fulfilled' && lateResult.value === null,
      lateResult === undefined ? '' : said(lateResult),
    )

    console.log('\nDeleting while something is being added')
    const doomedCrag = await newCrag('doomed')
    const holder = await newTrip('holder', [])
    const cragDelete = await overlap(
      (tx) => tx.insert(tripLocations).values({ trip_id: holder, location_id: doomedCrag }),
      () => deleteLocationCascade(doomedCrag, owner),
    )
    check('a crag being added to a trip is deleted', cragDelete.status === 'fulfilled' && cragDelete.value, said(cragDelete))
    const doomedTrip = await newTrip('doomed', [])
    const tripDelete = await overlap(
      (tx) => tx.insert(tripLocations).values({ trip_id: doomedTrip, location_id: crag }),
      () => deleteTrip(doomedTrip),
    )
    check('a trip being given a crag is deleted', tripDelete.status === 'fulfilled' && tripDelete.value.status === 200, said(tripDelete))

    const shared = await newCrag('shared')
    const sharing = await newTrip('sharing', [shared, crag])
    const editDuringDelete = await overlap(
      (tx) => tx.select().from(locations).where(eq(locations.id, shared)).for('update'),
      () => updateTrip(owner, sharing, { cragIds: [crag] }),
    )
    check('an edit dropping a crag that is held finishes', editDuringDelete.status === 'fulfilled', said(editDuringDelete))

    console.log('\nTwo alert checks')
    const warning = (id: string) => ({
      nws_alert_id: `${PREFIX}-${id}`, event: 'Flash Flood Warning', severity: 'Severe', certainty: 'Likely',
      headline: null, description: null, instruction: null, effective: null, expires: null, ends: null,
    })
    const stored = async () =>
      (await db.select().from(weatherAlerts).where(eq(weatherAlerts.location_id, crag))).map((a) => a.nws_alert_id).sort().join()
    const stamp = async () => (await db.select().from(locations).where(eq(locations.id, crag)))[0]?.alerts_checked_at?.toISOString()
    const asked = [new Date('2026-12-01T10:00:00Z'), new Date('2026-12-01T10:00:20Z'), new Date('2026-12-01T10:30:00Z')] as const
    await storeAlerts(crag, [warning('a'), warning('b')], asked[1])
    await storeAlerts(crag, [], asked[0])
    check('an older "no warnings" arriving late erases nothing', (await stored()) === `${PREFIX}-a,${PREFIX}-b`, await stored())
    check('and the stamp stays at the later check', (await stamp()) === asked[1].toISOString(), String(await stamp()))
    await storeAlerts(crag, [warning('b')], asked[2])
    check('the next check still removes a cancelled warning', (await stored()) === `${PREFIX}-b`, await stored())

    // A warning Postgres refuses: `event` is NOT NULL.
    const broken = { ...warning('broken'), event: null as unknown as string }
    const errors = await storeAlerts(crag, [broken, warning('c')], new Date('2026-12-01T11:00:00Z'))
    check('one warning that fails to store costs only itself', errors.length === 1 && (await stored()) === `${PREFIX}-c`, await stored())
    check('and leaves the stamp to age', (await stamp()) === asked[2].toISOString(), String(await stamp()))
    check('a crag that is gone is no failure', (await storeAlerts(vanished, [warning('a')], new Date())).length === 0)
  } catch (err) {
    failed++
    console.log(`\n  ERROR  ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    try {
      if (userId !== null) {
        const crags = await db.select({ id: locations.id }).from(locations).where(eq(locations.user_id, userId))
        for (const { id } of crags) await deleteLocationCascade(id, userId)
        const mine = (await db.select({ id: trips.id }).from(trips).where(eq(trips.user_id, userId))).map((t) => t.id)
        if (mine.length > 0) {
          await db.delete(tripLocations).where(inArray(tripLocations.trip_id, mine))
          await db.delete(trips).where(inArray(trips.id, mine))
        }
        await db.delete(users).where(eq(users.id, userId))
      }
      console.log('  cleaned up')
    } catch (err) {
      failed++
      console.log(
        `\n  COULD NOT CLEAN UP — remove the user "${PREFIX}-${STAMP}" and its crags and trips by hand: ` +
          (err instanceof Error ? err.message : String(err)),
      )
    }
    server.close()
    await pool.end()
  }

  console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILURES'} — ${passed} passed, ${failed} failed\n`)
  process.exit(failed === 0 ? 0 : 1)
}

run().catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})
