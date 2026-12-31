/**
 * Take one reading of everything the app depends on and print it as the JSON
 * document the uptime board stores (a private Claude artifact; `apps/api/README.md`
 * § Uptime board). A scheduled Claude session runs it twice a day.
 *
 *   npm run --silent uptime:snapshot        from `apps/api`; `DATABASE_URL` in the shell
 *
 * **Read-only**: selects, GETs and nothing else, so it is safe on production,
 * which is the only database worth reading here.
 *
 * Requests go through `curl` and `gh` because a cloud session's proxy adds the
 * cron-job.org key and Node's fetch does not use the proxy. Elsewhere the jobs
 * and the keys they prove read `unknown`.
 *
 * Open-Meteo's forecast host is not probed: its daily allowance is counted per
 * address, and a cloud session shares one that is often spent. The age of the
 * stored forecasts is the evidence instead.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { describeError } from '../lib/describeError.js'
import { buildItems, type CiRun, type DataReading, type JobReading, type JobRun, type Probe } from './uptimeItems.js'

const exec = promisify(execFile)
const REPO = 'timhogan-hd/weatherteam6'
const CRON_API = 'https://api.cron-job.org/jobs'
/** cron-job.org allows one request a second. */
const CRON_API_GAP_MS = 1_100

const PROBES: Readonly<Record<string, string>> = {
  web: 'https://weatherteam6.vercel.app/',
  api: 'https://weather-team6-api.vercel.app/health',
  ensemble: 'https://ensemble-api.open-meteo.com/v1/ensemble?latitude=45&longitude=-93&hourly=temperature_2m&models=gfs_seamless&forecast_days=1',
  geocoding: 'https://geocoding-api.open-meteo.com/v1/search?name=Duluth&count=1',
  nws: 'https://api.weather.gov/alerts/active/count',
  iem: 'https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json',
  mrms: 'https://noaa-mrms-pds.s3.amazonaws.com/?list-type=2&max-keys=1',
  usgs: 'https://api.waterdata.usgs.gov/ogcapi/v0/collections?f=json',
  wisconet: 'https://api.wisconet.wisc.edu/api/v1/stations/',
  uscrn: 'https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/',
  nominatim: 'https://nominatim.openstreetmap.org/status?format=json',
  tiles: 'https://tiles.openfreemap.org/styles/liberty',
  terrain: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/0/0/0.png',
}

/** Read a part, or null with the reason on stderr: one part failing must not lose the rest. */
async function attempt<T>(part: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (err) {
    console.error(`${part}: ${describeError(err)}`)
    return null
  }
}

/** The ones whose body says how fresh the service itself is. */
const READ_BODY = new Set(['api', 'iem', 'nws', 'nominatim'])
const MARK = '\n@@'

async function probe(id: string, url: string): Promise<Probe> {
  // One retry on a transient failure, so a single dropped request is not an outage.
  const keep = READ_BODY.has(id)
  const args = ['-sSL', '-m', '20', '--retry', '1', '-A', 'uptime-check/1.0', '-w', `${MARK}%{http_code} %{time_total}`, ...(keep ? [] : ['-o', '/dev/null']), url]
  const { stdout } = await exec('curl', args, { maxBuffer: 10_000_000 })
  const cut = stdout.lastIndexOf(MARK)
  const [code, secs] = stdout.slice(cut + MARK.length).split(' ').map(Number)
  let body: unknown = null
  try {
    if (keep) body = JSON.parse(stdout.slice(0, cut))
  } catch {
    // An error page: the code already says so, and a missing body leaves its facts out.
  }
  return { code: code || null, ms: secs === undefined || !Number.isFinite(secs) ? null : Math.round(secs * 1000), body }
}

async function getJson(url: string): Promise<unknown> {
  const { stdout } = await exec('curl', ['-sSf', '-m', '20', url], { maxBuffer: 10_000_000 })
  return JSON.parse(stdout)
}

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, CRON_API_GAP_MS))

type HistoryRow = JobRun & { identifier: string; sslCertExpiry?: number }

async function readJobs(): Promise<JobReading[]> {
  const { jobs } = (await getJson(CRON_API)) as { jobs: (Pick<JobReading, 'title' | 'enabled' | 'lastStatus' | 'lastDuration' | 'lastExecution' | 'nextExecution'> & { jobId: number; saveResponses: boolean })[] }
  const read: JobReading[] = []
  for (const job of jobs) {
    await pause()
    const rows = await attempt(`history of ${job.title}`, async () => ((await getJson(`${CRON_API}/${job.jobId}/history`)) as { history: HistoryRow[] }).history)
    const last = rows?.[0]
    let reply: JobReading['reply'] = null
    if (job.saveResponses && last !== undefined) {
      await pause()
      reply = await attempt(`last reply of ${job.title}`, async () => {
        const saved = (await getJson(`${CRON_API}/${job.jobId}/history/${last.identifier}`)) as { jobHistoryDetails: { body: string | null } }
        const body = JSON.parse(saved.jobHistoryDetails.body ?? 'null') as { data?: Record<string, unknown> | null } | null
        return body?.data ?? null
      })
    }
    const { title, enabled, lastStatus, lastDuration, lastExecution, nextExecution } = job
    read.push({ title, enabled, lastStatus, lastDuration, lastExecution, nextExecution, history: rows, reply, certExpiry: last?.sslCertExpiry ?? null })
  }
  return read
}

async function readCi(): Promise<CiRun[]> {
  const jq = '[.workflow_runs[] | {name, status, conclusion, created_at, updated_at, head_sha, html_url}]'
  const { stdout } = await exec('gh', ['api', `repos/${REPO}/actions/runs?branch=main&per_page=100`, '--jq', jq], { maxBuffer: 10_000_000 })
  return JSON.parse(stdout) as CiRun[]
}

async function readData(at: Date): Promise<DataReading> {
  const { and, count, countDistinct, desc, eq, gt, gte, lte, max, min, sql } = await import('drizzle-orm')
  const { db, pool } = await import('../db/index.js')
  const { locations, radarRainHours, sensorReadings, tripDayRecords, tripLocations, trips, weatherAlerts, weatherRuns } = await import('../db/schema.js')
  const { pointKeyForPlace } = await import('../lib/runs/pointKey.js')
  const day = (offset: number): string => new Date(at.getTime() + offset * 86_400_000).toISOString().slice(0, 10)
  const ago = (hours: number): Date => new Date(at.getTime() - hours * 3_600_000)
  try {
    const [places, runs, active, radar, radarDay, records, due, next, sensorCount, sensor, tables, size] = await Promise.all([
      db.select({ lat: locations.lat, lon: locations.lon, elevation_m: locations.elevation_m, checked: locations.alerts_checked_at, created: locations.created_at }).from(locations),
      db
        .select({ point: weatherRuns.point_key, model: weatherRuns.model, kind: weatherRuns.kind, checked: max(weatherRuns.checked_at), fetched: max(weatherRuns.fetched_at) })
        .from(weatherRuns)
        .groupBy(weatherRuns.point_key, weatherRuns.model, weatherRuns.kind),
      db.select({ n: countDistinct(weatherAlerts.nws_alert_id) }).from(weatherAlerts).where(gt(weatherAlerts.expires, at)),
      db.select({ newest: max(radarRainHours.valid_at) }).from(radarRainHours),
      db.select({ hours: countDistinct(radarRainHours.valid_at), cells: countDistinct(radarRainHours.cell_key) }).from(radarRainHours).where(gt(radarRainHours.valid_at, ago(24))),
      db.select({ newest: max(tripDayRecords.recorded_at), rows: count() }).from(tripDayRecords),
      // Inside the forecast's reach, and saved long enough ago for the six-hourly job to have met it.
      db
        .select({ n: countDistinct(trips.id) })
        .from(trips)
        // The job skips a trip whose crags are all deleted.
        .innerJoin(tripLocations, eq(tripLocations.trip_id, trips.id))
        .where(and(gte(trips.end_date, day(0)), lte(trips.start_date, day(7)), lte(trips.created_at, ago(13)))),
      db.select({ start: min(trips.start_date) }).from(trips).where(gte(trips.start_date, day(0))),
      db.select({ rows: count() }).from(sensorReadings),
      db.select().from(sensorReadings).orderBy(desc(sensorReadings.recorded_at)).limit(1),
      // Drizzle has no builder for the server's own statistics.
      db.execute<{ name: string; bytes: string; rows: string }>(
        sql`select relname as name, pg_total_relation_size(relid)::text as bytes, n_live_tup::text as rows from pg_stat_user_tables where schemaname = 'public' order by pg_total_relation_size(relid) desc`,
      ),
      db.execute<{ bytes: string }>(sql`select pg_database_size(current_database())::text as bytes`),
    ])
    const bytes = Number(size.rows[0]?.bytes ?? NaN)
    if (!Number.isFinite(bytes)) throw new Error('no database size')
    const checks = places.map((p) => p.checked).filter((d) => d !== null)
    const latest = sensor[0]
    return {
      // A place added minutes ago has not met the half-hourly job yet.
      points: [...new Set(places.filter((p) => p.created < ago(1)).map((p) => pointKeyForPlace({ lat: Number(p.lat), lon: Number(p.lon), elevation_m: p.elevation_m === null ? null : Number(p.elevation_m) })))],
      runs: runs.flatMap(({ point, model, kind, checked, fetched }) => {
        const current = checked !== null && (fetched === null || checked > fetched) ? checked : fetched
        return current === null ? [] : [{ point, model, kind, current }]
      }),
      alerts: {
        oldest: checks.length === 0 ? null : new Date(Math.min(...checks.map((d) => d.getTime()))),
        crags: places.length,
        neverChecked: places.filter((p) => p.checked === null && p.created < ago(1)).length,
        active: active[0]?.n ?? 0,
      },
      radar: { newest: radar[0]?.newest ?? null, cells: radarDay[0]?.cells ?? 0, hoursLastDay: radarDay[0]?.hours ?? 0 },
      trips: { newest: records[0]?.newest ?? null, rows: records[0]?.rows ?? 0, due: due[0]?.n ?? 0, nextStart: next[0]?.start ?? null },
      sensor: { newest: latest?.recorded_at ?? null, rows: sensorCount[0]?.rows ?? 0, tempC: latest?.temp_c ?? null, humidityPct: latest?.humidity_pct ?? null },
      bytes,
      tables: tables.rows.map((t) => ({ name: t.name, bytes: Number(t.bytes), rows: Number(t.rows) })),
    }
  } finally {
    await pool.end()
  }
}

async function run(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error('\nMissing DATABASE_URL — the Neon pooled connection string.\n')
    process.exit(2)
  }
  const at = new Date()
  const [probed, data, jobs, ciRuns] = await Promise.all([
    Promise.all(Object.entries(PROBES).map(async ([id, url]) => [id, (await attempt(id, () => probe(id, url))) ?? { code: null, ms: null, body: null }] as const)),
    attempt('database', () => readData(at)),
    attempt('cron-job.org', readJobs),
    attempt('GitHub', readCi),
  ])
  console.log(JSON.stringify({ at: at.toISOString(), items: buildItems({ at, probes: Object.fromEntries(probed), data, jobs, ciRuns }) }))
}

run().catch((err: unknown) => {
  console.error(describeError(err))
  process.exitCode = 1
})
