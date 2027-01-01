import { connect } from 'node:tls'
import { describeError } from '../describeError.js'
import { logger } from '../logger.js'
import { fetchWithRetry, UpstreamStatusError } from '../weather/openMeteo.js'
import { PROBES, READ_BODY } from './probes.js'
import { readData } from './readData.js'
import { buildItems, type CiRun, type Probe, type UptimeItem } from './uptimeItems.js'

/**
 * The uptime reading as the API itself can take it, for the phone widget's Refresh
 * (owner, 2026-12-31: one tap updates everything).
 *
 * It differs from `uptime:snapshot` in two ways. The API holds no cron-job.org key, so each job is
 * judged by what it stored; and it does not call itself, since answering is the proof.
 */

/** What the widget draws, and all that leaves: the address is public (`routes/health.ts`). */
export type PublicItem = Pick<UptimeItem, 'id' | 'name' | 'state' | 'feeds' | 'brief' | 'value' | 'last'>
export type LiveReading = { at: string; items: PublicItem[] }

/** The phone gives up on a request after 15 s, so a slow source is cut off before that. */
const READ_MS = 9_000
/** Anyone can call the address, and a reading costs a database visit and a dozen requests. */
export const REUSE_MS = 60_000

const USER_AGENT = { 'User-Agent': 'WeatherTeam6/1.0 (https://weatherteam6.vercel.app)' }
const CI_RUNS = 'https://api.github.com/repos/TimHogan-HD/WeatherTeam6/actions/runs?branch=main&per_page=50'
const API_HOST = 'weather-team6-api.vercel.app'

/** A part's reading, or `missed` with the reason logged, when it fails or is not in by `READ_MS`. */
async function within<T>(part: string, read: Promise<T>, missed: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('not in time')), READ_MS)
    })
    return await Promise.race([read, late])
  } catch (err) {
    logger.warn({ part, err: describeError(err) }, '[uptime] part not read')
    return missed
  } finally {
    clearTimeout(timer)
  }
}

async function probe(id: string, url: string, deadline: number): Promise<Probe> {
  const start = Date.now()
  try {
    const res = await fetchWithRetry(url, 2, USER_AGENT, deadline)
    const ms = Date.now() - start
    if (!READ_BODY.has(id)) {
      await res.body?.cancel()
      return { code: res.status, ms, body: null }
    }
    // An error page is not JSON: the code already says so.
    return { code: res.status, ms, body: await res.json().catch(() => null) }
  } catch (err) {
    if (err instanceof UpstreamStatusError) return { code: err.status, ms: Date.now() - start, body: null }
    throw err
  }
}

async function readCi(deadline: number): Promise<CiRun[]> {
  const res = await fetchWithRetry(CI_RUNS, 2, USER_AGENT, deadline)
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const body = (await res.json()) as { workflow_runs?: CiRun[] }
  if (!Array.isArray(body.workflow_runs)) throw new Error('GitHub answered without runs')
  return body.workflow_runs
}

function readCertExpiry(): Promise<Date | null> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: API_HOST, port: 443, servername: API_HOST, timeout: READ_MS }, () => {
      const until = new Date(socket.getPeerCertificate().valid_to)
      socket.destroy()
      resolve(Number.isNaN(until.getTime()) ? null : until)
    })
    socket.on('timeout', () => socket.destroy(new Error('timed out')))
    socket.on('error', reject)
  })
}

async function takeReading(): Promise<LiveReading> {
  const at = new Date()
  const deadline = at.getTime() + READ_MS
  const unanswered: Probe = { code: null, ms: null, body: null }
  const [probed, data, ciRuns, certExpiry] = await Promise.all([
    Promise.all(
      Object.entries(PROBES)
        .filter(([id]) => id !== 'api')
        .map(async ([id, url]) => [id, await within(id, probe(id, url, deadline), unanswered)] as const),
    ),
    within('database', readData(at), null),
    within('GitHub', readCi(deadline), null),
    within('certificate', readCertExpiry(), null),
  ])
  const probes = { ...Object.fromEntries(probed), api: { code: 200, ms: null, body: null } }
  const items = buildItems({ at, probes, data, jobs: null, withoutScheduler: { certExpiry }, ciRuns })
  return {
    at: at.toISOString(),
    // `JSON.stringify` leaves out the keys an item does not have.
    items: items.map(({ id, name, state, feeds, brief, value, last }) => ({ id, name, state, feeds, brief, value, last }) as PublicItem),
  }
}

let latest: { from: number; reading: Promise<LiveReading> } | null = null

/** The reading, shared by every caller for `REUSE_MS`: a burst of calls takes one. */
export function liveReading(now: number = Date.now()): Promise<LiveReading> {
  if (latest !== null && now - latest.from < REUSE_MS) return latest.reading
  const taken = { from: now, reading: takeReading() }
  latest = taken
  // A failed reading is not worth a minute of repeats.
  taken.reading.catch(() => {
    if (latest === taken) latest = null
  })
  return taken.reading
}
