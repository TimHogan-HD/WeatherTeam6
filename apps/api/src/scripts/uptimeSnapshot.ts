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
import { PROBES, READ_BODY } from '../lib/uptime/probes.js'
import { buildItems, type CiRun, type JobReading, type JobRun, type Probe } from '../lib/uptime/uptimeItems.js'

const exec = promisify(execFile)
const REPO = 'timhogan-hd/weatherteam6'
const CRON_API = 'https://api.cron-job.org/jobs'
/** cron-job.org allows one request a second. */
const CRON_API_GAP_MS = 1_100

/** Read a part, or null with the reason on stderr: one part failing must not lose the rest. */
async function attempt<T>(part: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (err) {
    console.error(`${part}: ${describeError(err)}`)
    return null
  }
}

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

async function run(): Promise<void> {
  if (!process.env['DATABASE_URL']) {
    console.error('\nMissing DATABASE_URL — the Neon pooled connection string.\n')
    process.exit(2)
  }
  const at = new Date()
  const [probed, data, jobs, ciRuns] = await Promise.all([
    Promise.all(Object.entries(PROBES).map(async ([id, url]) => [id, (await attempt(id, () => probe(id, url))) ?? { code: null, ms: null, body: null }] as const)),
    attempt('database', async () => {
      // Here and not at the top: the database module throws when `DATABASE_URL` is unset.
      const { readData } = await import('../lib/uptime/readData.js')
      const { pool } = await import('../db/index.js')
      try {
        return await readData(at)
      } finally {
        await pool.end()
      }
    }),
    attempt('cron-job.org', readJobs),
    attempt('GitHub', readCi),
  ])
  console.log(JSON.stringify({ at: at.toISOString(), items: buildItems({ at, probes: Object.fromEntries(probed), data, jobs, ciRuns }) }))
}

run().catch((err: unknown) => {
  console.error(describeError(err))
  process.exitCode = 1
})
