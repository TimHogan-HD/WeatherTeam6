/**
 * Acceptance check for what `GET /list` reads from the database (PERF-03,
 * PERF-04): one query per question however many crags there are, and no
 * hours of a model nothing on the list uses.
 *
 * Usage, from `apps/api`:
 *   $env:DATABASE_URL = "<Neon pooled connection string>"
 *   npm run check:list-reads
 *
 * It stores its own forecast runs, so unlike `check:list` it needs no upstream
 * and `ci.yml` runs it. Any request to a weather service fails the check: it
 * would mean a stored run was not used. The radar bucket is answered "not
 * found" here, which the list draws as no recent frame.
 *
 * What it holds:
 *   - the queries for six crags number the same as for one;
 *   - each crag gets its own rows out of the shared query, not a neighbour's;
 *   - only `gfs_seamless`'s hours are read, and the answer is the one every
 *     model's hours would have given;
 *   - a crag with no stored `gfs_seamless` run has no score, though five other
 *     models are stored there.
 *
 * Rows go under an obvious prefix, at points in the Gulf of Mexico no crag
 * sits on, and are removed in a `finally`, loudly if that fails. console rather
 * than the logger: this is an operator CLI and its output is the result.
 */

import { parseNumericRequired, type ApiResponse, type ListResponse } from '@weatherteam6/types'
import type { DailyForecast, EnsembleHour, HourlyPoint } from '../lib/weather/openMeteo.js'

const PORT = 3098
const BASE = `http://127.0.0.1:${PORT}/api/v1`
const TOKEN_SECRET = 'local-acceptance-token-secret'
const PREFIX = 'zz-check-list-reads'
const OFFSET_S = -21_600
const HOUR_MS = 3_600_000
const TRAILING_HOURS = 7 * 24
const AHEAD_HOURS = 8 * 24
const CRAGS = 6

let passed = 0
let failed = 0

function check(label: string, ok: boolean, detail = ''): void {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === '' ? '' : ` (${detail})`}`)
}

const localStamp = (t: number): string => new Date(t + OFFSET_S * 1000).toISOString().slice(0, 16)

/** One hour, warmer at each next crag so a mixed-up row shows, and wet on day three. */
function hourAt(t: number, warmBy: number, from: number): HourlyPoint {
  const local = new Date(t + OFFSET_S * 1000).getUTCHours()
  const sun = Math.max(0, Math.sin(((local - 6) / 12) * Math.PI))
  return {
    valid_at_local: localStamp(t),
    temp_c: 6 + warmBy + 8 * sun,
    dewpoint_c: 1,
    humidity_pct: 60,
    precip_mm: Math.floor((t - from) / (24 * HOUR_MS)) === 3 ? 0.6 : 0,
    wind_kmh: 10,
    wind_gust_kmh: 18,
    wind_dir_deg: 270,
    cloud_pct: 30,
    precip_prob_pct: 10,
    pressure_hpa: 990,
    shortwave_wm2: 600 * sun,
    sunshine_s: sun > 0 ? 2400 : 0,
    snowfall_cm: 0,
    snow_depth_m: 0,
  }
}

async function run(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error('\nMissing DATABASE_URL — the Neon pooled connection string.\n')
    process.exit(2)
  }
  process.env['API_SHARED_SECRET'] = 'local-acceptance-check'
  process.env['AUTH_TOKEN_SECRET'] = TOKEN_SECRET
  process.env['LOG_LEVEL'] ??= 'error'

  // Before anything imports a fetcher: the only host this check may reach is itself.
  const realFetch = globalThis.fetch
  const upstream: string[] = []
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname === '127.0.0.1') return realFetch(input, init)
    if (url.hostname === 'noaa-mrms-pds.s3.amazonaws.com') return new Response(null, { status: 404 })
    upstream.push(url.hostname)
    return new Response(null, { status: 404 })
  }

  const { createApp } = await import('../index.js')
  const { db, pool } = await import('../db/index.js')
  const { locations, radarRainHours, users, weatherAlerts } = await import('../db/schema.js')
  const { deleteLocationCascade } = await import('../lib/locations/deleteLocation.js')
  const { hashPassword } = await import('../lib/auth/password.js')
  const { signToken, expiryFrom } = await import('../lib/auth/token.js')
  const { toConditionsReadings, skyToday } = await import('../lib/runs/conditionsReadings.js')
  const { getHourlySeries } = await import('../lib/runs/fetchHourlySeries.js')
  const { THERMAL_MODEL } = await import('../lib/runs/hourlyReadings.js')
  const { pointKeyForPlace, radarKeyFor } = await import('../lib/runs/pointKey.js')
  const { scoringLocationFor } = await import('../lib/runs/scoringLocation.js')
  const { deleteRunsForPoint, storeDeterministicRun, storeEnsembleRun } = await import('../lib/runs/storeRun.js')
  const { readerScoringFor } = await import('../lib/preferences/preferences.js')
  const { DETERMINISTIC_MODELS, localDateString } = await import('../lib/weather/openMeteo.js')
  const { eq, inArray } = await import('drizzle-orm')

  // Every read outside a transaction goes through `pool.query`.
  let queries: { text: string; rows: number }[] = []
  const query = pool.query.bind(pool) as (...args: unknown[]) => Promise<{ rows: unknown[] }>
  pool.query = (async (...args: unknown[]) => {
    const result = await query(...args)
    const first = args[0]
    queries.push({ text: typeof first === 'string' ? first : (first as { text: string }).text, rows: result.rows.length })
    return result
  }) as unknown as typeof pool.query
  const rowsFrom = (table: string): number =>
    queries.filter((q) => q.text.includes(`from "${table}"`)).reduce((sum, q) => sum + q.rows, 0)

  const server = createApp().listen(PORT)
  await new Promise<void>((resolve) => server.once('listening', resolve))

  const userIds: string[] = []
  const placeIds: { id: string; userId: string }[] = []
  const pointKeys: string[] = []
  const cellKeys: string[] = []

  try {
    const now = new Date()
    const thisHour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS
    const from = thisHour - TRAILING_HOURS * HOUR_MS
    const span = (start: number, count: number): number[] => Array.from({ length: count }, (_, i) => start + i * HOUR_MS)

    const addUser = async (who: string): Promise<string> => {
      const [row] = await db
        .insert(users)
        .values({ username: `${PREFIX}-${who}-${Date.now()}`, password_hash: await hashPassword(`correct-horse-${who}`), name: `ZZ list reads ${who}` })
        .returning({ id: users.id })
      if (row === undefined) throw new Error(`could not create user ${who}`)
      userIds.push(row.id)
      return row.id
    }

    /** A crag with a full set of stored runs, `i` degrees warmer than the first. */
    const addCrag = async (userId: string, i: number, models: readonly string[]): Promise<string> => {
      const point = { lat: 25.1 + i / 10, lon: -90.05, elevation_m: null }
      const key = pointKeyForPlace(point)
      pointKeys.push(key)
      cellKeys.push(radarKeyFor(point))
      const [row] = await db
        .insert(locations)
        .values({ user_id: userId, name: `ZZ list reads ${i}`, lat: String(point.lat), lon: String(point.lon), is_climbing_location: true, rock_type: 'granite' })
        .returning({ id: locations.id })
      if (row === undefined) throw new Error(`could not create crag ${i}`)
      placeIds.push({ id: row.id, userId })

      const result = (names: readonly string[], start: number, count: number) => ({
        models: names.map((model, m) => ({
          model,
          probability_is_shared: false,
          // Every other model is far warmer than GFS, so reading one by mistake moves the score.
          hours: span(start, count).map((t) => hourAt(t, model === THERMAL_MODEL ? i : 15 + m, from)),
        })),
        unavailable_models: [],
        utc_offset_seconds: OFFSET_S,
        time_zone: null,
        model_elevation_m: 0,
        fetched_at: now,
      })
      if (models.includes(THERMAL_MODEL)) {
        const all = span(from, TRAILING_HOURS + AHEAD_HOURS)
        await storeDeterministicRun(key, result([THERMAL_MODEL], from, all.length), {
          models: [THERMAL_MODEL, 'ecmwf_ifs025', 'icon_seamless'],
          byLocal: new Map(all.map((t) => [localStamp(t), hourAt(t, i, from).precip_mm])),
          snowByLocal: new Map(all.map((t) => [localStamp(t), 0])),
        })
      }
      // From local midnight, as the forecast-only request answers.
      const midnight = Date.parse(`${localDateString(now, OFFSET_S)}T00:00:00Z`) - OFFSET_S * 1000
      await storeDeterministicRun(key, result(models.filter((m) => m !== THERMAL_MODEL), midnight, AHEAD_HOURS))

      const days = Array.from({ length: 7 }, (_, d): DailyForecast => ({
        date: localDateString(new Date(midnight + (d * 24 + 12) * HOUR_MS), OFFSET_S),
        precip_mm_p10: 0,
        precip_mm_p50: 0,
        precip_mm_p90: 1,
        temp_c_min: 6 + i,
        temp_c_max: 14 + i,
        wind_kmh_max: 12,
        humidity_pct: 60,
        dewpoint_c: 1,
        shortwave_wm2: 200,
      }))
      const hours = span(midnight, 7 * 24).map((t): EnsembleHour => {
        const temp = hourAt(t, i, from).temp_c
        return {
          valid_at_local: localStamp(t),
          precip_mm_p10: 0,
          precip_mm_p50: 0,
          precip_mm_p90: 0.4,
          temp_c_p10: temp,
          temp_c_p50: temp,
          temp_c_p90: temp,
          wind_kmh_p10: 5,
          wind_kmh_p50: 10,
          wind_kmh_p90: 15,
          precip_mm_mean: 0.1,
          members_wet: 20,
          member_count: 143,
          model_member_counts: { gfs_seamless: 31 },
        }
      })
      await storeEnsembleRun(key, { daily: { days, model_sources: ['gfs_seamless'], utc_offset_seconds: OFFSET_S, time_zone: null }, hours, fetched_at: now })
      await db.insert(radarRainHours).values(
        span(thisHour - 5 * HOUR_MS, 5).map((t) => ({ cell_key: radarKeyFor(point), valid_at: new Date(t), precip_mm: 0 })),
      )
      await db.insert(weatherAlerts).values({
        location_id: row.id,
        nws_alert_id: `${PREFIX}-${i}-${row.id}`,
        event: `Test ${i}`,
        severity: 'Moderate',
        certainty: 'Likely',
        expires: new Date(now.getTime() + HOUR_MS),
      })
      return row.id
    }

    const list = async (userId: string): Promise<ListResponse> => {
      queries = []
      const token = signToken({ sub: userId, exp: expiryFrom() }, TOKEN_SECRET)
      const res = await fetch(`${BASE}/list`, { headers: { Authorization: `Session ${token}` } })
      const { data } = (await res.json()) as ApiResponse<ListResponse>
      if (data === null) throw new Error(`GET /list answered ${res.status} with no body`)
      return data
    }

    console.log(`\nStoring one crag for one reader and ${CRAGS} for another, six models each`)
    const one = await addUser('one')
    const many = await addUser('many')
    const lone = await addUser('no-gfs')
    await addCrag(one, 0, DETERMINISTIC_MODELS)
    const ids: string[] = []
    for (let i = 1; i <= CRAGS; i++) ids.push(await addCrag(many, i, DETERMINISTIC_MODELS))
    await addCrag(lone, CRAGS + 1, DETERMINISTIC_MODELS.filter((m) => m !== THERMAL_MODEL))

    console.log('\n1. The number of queries does not grow with the number of crags')
    await list(one)
    const forOne = queries.length
    const body = await list(many)
    const forMany = queries.length
    const hourRows = rowsFrom('weather_run_hours')
    console.log(`  (${forOne} queries for one crag, ${forMany} for ${CRAGS}, ${hourRows} model hours read)`)
    check('six crags take the queries one crag takes', forOne > 0 && forMany === forOne, `${forOne} then ${forMany}`)

    console.log('\n2. Every crag gets its own rows')
    const parts = ids.map((id) => body.places.find((p) => p.location_id === id))
    check('every part answered 200', parts.every((p) => p?.forecast.status === 200 && p.alerts.status === 200 && p.conditions?.status === 200))
    check('each forecast is its own', parts.every((p, n) => p?.forecast.data?.[0]?.temp_c_max === 15 + n), JSON.stringify(parts.map((p) => p?.forecast.data?.[0]?.temp_c_max)))
    check('each warning is its own', parts.every((p, n) => p?.alerts.data?.length === 1 && p.alerts.data[0]?.event === `Test ${n + 1}`))
    const upper = await fetch(`${BASE}/alerts/${ids[0]?.toUpperCase()}`, {
      headers: { Authorization: `Session ${signToken({ sub: many, exp: expiryFrom() }, TOKEN_SECRET)}` },
    })
    check('an id in capitals still finds its warning', ((await upper.json()) as ApiResponse<unknown[]>).data?.length === 1)
    check('every crag has readings', parts.every((p) => p?.conditions?.data?.readings.unavailable_reason === null), JSON.stringify(parts.map((p) => p?.conditions?.data?.readings.unavailable_reason)))

    console.log('\n3. Only the scoring model’s hours are read, and the answer is unchanged by it')
    check('the hours read are GFS’s alone', hourRows === CRAGS * (TRAILING_HOURS + AHEAD_HOURS), `${hourRows} rows`)
    const reader = await readerScoringFor(many)
    const rows = await db.select().from(locations).where(inArray(locations.id, ids))
    for (const [n, id] of ids.entries()) {
      const row = rows.find((r) => r.id === id)
      const answer = parts[n]?.conditions?.data
      if (row === undefined || answer == null) throw new Error('a crag is missing')
      const scoring = scoringLocationFor({ ...row, known_crag: null }, reader)
      if (scoring === null) throw new Error('a crag was not scored')
      queries = []
      const at = new Date()
      const series = await getHourlySeries(
        { id, lat: parseNumericRequired(row.lat), lon: parseNumericRequired(row.lon), elevation_m: null },
        { allModels: false, now: at, scoring },
      )
      const today = localDateString(at, OFFSET_S)
      const full = JSON.stringify([toConditionsReadings(series, today, at, scoring.climbHours), skyToday(series, today)])
      const read = rowsFrom('weather_run_hours')
      check(`crag ${n + 1} says what all six models’ hours give`, full === JSON.stringify([answer.readings, answer.sky_today]) && read > TRAILING_HOURS + AHEAD_HOURS, `${read} rows read`)
    }

    console.log('\n4. A crag with no GFS run has no score, whatever else is stored')
    const bare = (await list(lone)).places[0]?.conditions?.data
    check('the readings are withheld, with the reason', bare != null && bare.readings.unavailable_reason !== null, JSON.stringify(bare?.readings.unavailable_reason))
    check('no other model’s hours were read in its place', rowsFrom('weather_run_hours') === 0)

    check('no weather service was asked for anything', upstream.length === 0, [...new Set(upstream)].join(', '))
  } catch (err) {
    failed++
    console.log(`\n  ERROR  ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    let cleaned = true
    try {
      for (const p of placeIds) await deleteLocationCascade(p.id, p.userId)
      for (const key of pointKeys) await deleteRunsForPoint(key)
      if (cellKeys.length > 0) await db.delete(radarRainHours).where(inArray(radarRainHours.cell_key, cellKeys))
      for (const id of userIds) await db.delete(users).where(eq(users.id, id))
    } catch (err) {
      cleaned = false
      console.log(`\n  CLEANUP FAILED: ${err instanceof Error ? err.message : String(err)}`)
    }
    console.log(cleaned ? '\n  cleaned up the test rows' : `\n  COULD NOT CLEAN UP: remove the users named "${PREFIX}-*" and their locations by hand`)
    if (!cleaned) failed++
    server.close()
    await pool.end()
  }

  console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILURES'}: ${passed} passed, ${failed} failed\n`)
  process.exit(failed === 0 ? 0 : 1)
}

run().catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})
