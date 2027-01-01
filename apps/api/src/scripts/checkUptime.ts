/**
 * Acceptance check for `GET /health/uptime`, the reading behind the phone widget's Refresh.
 *
 *   npm run check:uptime      against a local database (`npm run db:local` prints what to set)
 *
 * Why a script: its queries, two of them raw SQL over the server's own statistics, only mean
 * anything against Postgres, and the address is public, so what it gives a stranger is checked here.
 * Every outside fetch is answered by this script. The certificate is not a fetch: that one TLS
 * handshake reaches the production API and its row is not asserted, so CI never depends on it.
 * It writes no rows.
 */
import type { ApiResponse } from '@weatherteam6/types'
import { requireCheckDatabase } from './checkDatabase.js'
import type { LiveReading } from '../lib/uptime/liveReading.js'

const PORT = 3094
const URL_UNDER_CHECK = `http://127.0.0.1:${PORT}/health/uptime`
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
  const { pool } = await import('../db/index.js')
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
    check('jobs are judged without cron-job.org', items.filter((i) => i.id.startsWith('job-')).length === 5 && state('job-prune-runs') === 'ok')
    const extra = [...new Set(items.flatMap((i) => Object.keys(i)))].filter((k) => !PUBLIC_KEYS.includes(k))
    check('nothing leaves but the public keys', items.length > 0 && extra.length === 0, extra.join(', '))
    const again = (await second.json()) as ApiResponse<LiveReading>
    check('two calls at once share one reading', again.data?.at === data?.at && new Set(asked).size === asked.length, `${asked.length} requests`)
    check('and it never calls itself', !asked.some((u) => u.includes('weather-team6-api')))
  } finally {
    server.close()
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
