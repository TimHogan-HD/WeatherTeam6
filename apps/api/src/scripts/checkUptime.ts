/**
 * Acceptance check for `GET /health/uptime`, the reading behind the phone widget's Refresh.
 *
 *   npm run check:uptime      against a local database (`npm run db:local` prints what to set)
 *
 * Why a script: its queries, two of them raw SQL over the server's own statistics, only mean
 * anything against Postgres, and the address is public, so what it gives a stranger is checked here.
 * Every outside fetch is answered by this script. The certificate is not a fetch: that one TLS
 * handshake reaches the production API and its row is not asserted, so CI never depends on it.
 * It writes one forecast run under an obvious point key and deletes it in `finally`.
 */
import type { ApiResponse } from '@weatherteam6/types'
import { requireCheckDatabase } from './checkDatabase.js'
import type { LiveReading } from '../lib/uptime/liveReading.js'

const PORT = 3094
const URL_UNDER_CHECK = `http://127.0.0.1:${PORT}/health/uptime`
const POINT = `zz-check-uptime-${Date.now()}`
const PUBLIC_KEYS = ['id', 'name', 'state', 'feeds', 'brief', 'value', 'last']

let passed = 0
let failed = 0
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `: ${detail}` : ''}`)
}

async function run(): Promise<void> {
  await requireCheckDatabase()
  process.env['LOG_LEVEL'] ??= 'error'

  const real = globalThis.fetch
  const asked: string[] = []
  globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('http://127.0.0.1')) return real(input, init)
    asked.push(url)
    if (url.includes('api.github.com')) {
      const at = new Date().toISOString()
      const workflow_runs = ['CI', 'UI check'].map((name) => ({ name, status: 'completed', conclusion: 'success', created_at: at, updated_at: at, head_sha: 'abcdef1', html_url: 'https://github.com/x' }))
      return Promise.resolve(Response.json({ workflow_runs }))
    }
    if (url.includes('wisconet')) return Promise.resolve(new Response('no', { status: 404 }))
    return Promise.resolve(Response.json({}))
  }

  const { createApp } = await import('../index.js')
  const { db, pool } = await import('../db/index.js')
  const { weatherRuns } = await import('../db/schema.js')
  const { eq } = await import('drizzle-orm')
  const { readData } = await import('../lib/uptime/readData.js')
  const { confirmRuns } = await import('../lib/runs/storeRun.js')
  const server = createApp().listen(PORT)
  try {
    const [first, second] = await Promise.all([fetch(URL_UNDER_CHECK), fetch(URL_UNDER_CHECK)])
    const { data, error } = (await first.json()) as ApiResponse<LiveReading>
    check('answers 200 with no credential', first.status === 200 && error === null, `${first.status} ${String(error)}`)
    const items = data?.items ?? []
    const state = (id: string): string | undefined => items.find((i) => i.id === id)?.state
    check('the database answered every query', state('neon') === 'ok' && state('k-db') === 'ok', `${state('neon')}`)
    check('its size was read', items.find((i) => i.id === 'l-size')?.value !== undefined)
    check('GitHub’s runs were read', state('ci') === 'ok' && state('ui') === 'ok')
    check('a service that answers an error is down, one that answers is not', state('wisconet') === 'down' && state('nws') === 'ok')
    // Not which verdict: other checks share CI's database and store runs of every age.
    const jobs = items.filter((i) => i.id.startsWith('job-'))
    check('jobs are judged without cron-job.org', jobs.length === 5 && jobs.every((i) => i.state !== 'unknown'), jobs.map((i) => `${i.name} ${i.state}`).join(', '))
    const extra = [...new Set(items.flatMap((i) => Object.keys(i)))].filter((k) => !PUBLIC_KEYS.includes(k))
    check('nothing leaves but the public keys', items.length > 0 && extra.length === 0, extra.join(', '))
    const again = (await second.json()) as ApiResponse<LiveReading>
    check('two calls at once share one reading', again.data?.at === data?.at && new Set(asked).size === asked.length, `${asked.length} requests`)
    // What tells the job from a reader: both store a run, only the job confirms one.
    // Days ahead, so that no run another check stores meanwhile can be the newest.
    const now = new Date()
    const fetched_at = new Date(now.getTime() + 30 * 86_400_000)
    const confirmed = new Date(fetched_at.getTime() + 30 * 60_000)
    const collected = async (): Promise<number> => (await readData(now)).collected?.getTime() ?? 0
    await db.insert(weatherRuns).values({ point_key: POINT, model: 'gfs_seamless', kind: 'deterministic', fetched_at, checked_at: fetched_at, utc_offset_seconds: 0 })
    check('a run a reader stored does not count as the job', (await collected()) < fetched_at.getTime())
    await confirmRuns(POINT, [{ model: 'gfs_seamless', fetched_at }], confirmed)
    check('a run the job confirmed does', (await collected()) === confirmed.getTime())
    check('and it never calls itself', !asked.some((u) => u.includes('weather-team6-api')))
  } finally {
    server.close()
    await db.delete(weatherRuns).where(eq(weatherRuns.point_key, POINT)).catch(() => {
      failed++
      console.error(`  cleanup failed: delete weather_runs where point_key = ${POINT}`)
    })
    await pool.end()
    globalThis.fetch = real
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exitCode = failed === 0 ? 0 : 1
}

run().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'check failed')
  process.exitCode = 1
})
