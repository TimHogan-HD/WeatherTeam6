import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import express from 'express'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CollectSnapshot } from '../lib/runs/collectRuns.js'

/**
 * `POST /api/cron/collect-runs` answers by `REPLY_BY_MS` whether or not
 * the collection has finished, and hands an unfinished one to `afterResponse`
 * rather than dropping it. The collection itself is `collectRuns.test.ts`'s.
 * Every job that calls upstream does the same, and answers a 500 with its counts
 * when a finished run saved nothing because something failed.
 */

vi.mock('../db/index.js', () => ({ db: {}, pool: {} }))

let finish: () => void = () => {}
let started = 0
const snapshot = vi.fn<() => CollectSnapshot>()
vi.mock('../lib/runs/collectRuns.js', () => ({
  startCollection: () => {
    started += 1
    return {
      done: new Promise<void>((resolve) => {
        finish = resolve
      }),
      snapshot,
    }
  },
}))
type Job = 'check-alerts' | 'record-trips' | 'collect-radar' | 'collect-sensors' | 'prune-runs'
/** Each job's calls, and the promise its last call is waiting on. */
const jobs = new Map<Job, { calls: number; resolve: (v: unknown) => void; reject: (e: Error) => void }>()
function job(name: Job): () => Promise<unknown> {
  return () =>
    new Promise((resolve, reject) => {
      jobs.set(name, { calls: (jobs.get(name)?.calls ?? 0) + 1, resolve, reject })
    })
}
vi.mock('../lib/alerts/checkAlerts.js', () => ({ runAlertsCheck: job('check-alerts') }))
vi.mock('../lib/trips/recordTripDays.js', () => ({ recordTripDays: job('record-trips') }))
vi.mock('../lib/runs/radarRain.js', () => ({ collectRadarRain: job('collect-radar') }))
vi.mock('../lib/sensors/collectSensors.js', () => ({ collectSensors: job('collect-sensors') }))
vi.mock('../lib/runs/pruneRuns.js', () => ({ pruneWeatherRuns: job('prune-runs') }))
const afterResponse = vi.fn()
vi.mock('../lib/afterResponse.js', () => ({ afterResponse }))

const { cronRouter, REPLY_BY_MS } = await import('./cron.js')

type Reply = { data: Record<string, unknown> | null; error: string | null; status: number }

const base: CollectSnapshot = {
  locations: 2,
  points: 2,
  runsStored: 1,
  hoursStored: 48,
  runsConfirmed: 0,
  failed: [],
  deterministicFailed: [],
  ensembleFailed: [],
  ensembleDeferred: [],
  staleMetadata: [],
  unreadableMetadata: [],
  fetches: { thermal: 0, forecastOnly: 0, ensemble: 1 },
  rateLimited: { thermal: 0, forecastOnly: 0, ensemble: 0 },
  complete: false,
  pending: ['pt:45,-93@400'],
}

let server: Server
let url: string
let origin: string

beforeAll(async () => {
  process.env['CRON_SECRET'] = 'test-cron-secret'
  process.env['GOVEE_API_KEY'] = 'test-govee-key'
  const app = express()
  app.use('/api/cron', cronRouter)
  server = app.listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/api/cron`
  url = `${origin}/collect-runs`
})

afterAll(() => {
  server.close()
  delete process.env['CRON_SECRET']
  delete process.env['GOVEE_API_KEY']
})

afterEach(() => {
  vi.useRealTimers()
  afterResponse.mockClear()
})

function call(to: string = url): Promise<Response> {
  return fetch(to, { method: 'POST', headers: { 'x-cron-secret': 'test-cron-secret' } })
}

describe('POST /api/cron/collect-runs', () => {
  it('stays under cron-job.org’s 30 s', () => {
    expect(REPLY_BY_MS).toBeLessThan(30_000)
  })

  it('answers the snapshot at the deadline and keeps the collection running', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    snapshot.mockReturnValue(base)
    const pending = call()
    // Let the request reach the handler before moving the clock. `vi.waitFor`
    // polls on `setTimeout`, which is faked here, so poll on `setImmediate`.
    const before = started
    while (started === before) await new Promise((r) => setImmediate(r))
    await vi.advanceTimersByTimeAsync(REPLY_BY_MS)
    const res = await pending
    const body = (await res.json()) as { data: CollectSnapshot }

    expect(res.status).toBe(200)
    expect(body.data.complete).toBe(false)
    expect(body.data.pending).toEqual(['pt:45,-93@400'])
    expect(afterResponse).toHaveBeenCalledTimes(1)
    finish()
  })

  it('answers the whole result, with nothing handed on, when it finishes in time', async () => {
    snapshot.mockReturnValue({ ...base, complete: true, pending: [], runsStored: 2 })
    const before = started
    const pending = call()
    while (started === before) await new Promise((r) => setImmediate(r))
    finish()
    const res = await pending
    const body = (await res.json()) as { data: CollectSnapshot }

    expect(res.status).toBe(200)
    expect(body.data.complete).toBe(true)
    expect(afterResponse).not.toHaveBeenCalled()
  })

  async function finishedWith(snap: Partial<CollectSnapshot>): Promise<{ status: number; body: Reply }> {
    snapshot.mockReturnValue({ ...base, complete: true, pending: [], runsStored: 0, hoursStored: 0, ...snap })
    const before = started
    const pending = call()
    while (started === before) await new Promise((r) => setImmediate(r))
    finish()
    const res = await pending
    return { status: res.status, body: (await res.json()) as Reply }
  }

  it('answers a 500 with its counts when every point failed (T1-08)', async () => {
    const { status, body } = await finishedWith({ failed: ['pt:44,-92@300', 'pt:45,-93@400'] })
    expect(status).toBe(500)
    expect(body.status).toBe(500)
    expect(body.error).toMatch(/2 point/)
    expect(body.data).toMatchObject({ points: 2, runsStored: 0, failed: ['pt:44,-92@300', 'pt:45,-93@400'] })
  })

  it('stays a 200 naming the failure when only some points failed', async () => {
    const { status, body } = await finishedWith({ runsStored: 1, failed: ['pt:45,-93@400'] })
    expect(status).toBe(200)
    expect(body.error).toBeNull()
    expect(body.data).toMatchObject({ failed: ['pt:45,-93@400'] })
  })

  it('stays a 200 with no locations, and when every copy was already current', async () => {
    expect((await finishedWith({ locations: 0, points: 0 })).status).toBe(200)
    expect((await finishedWith({ runsConfirmed: 14 })).status).toBe(200)
  })

  it('stays a 200 when the one fetch due failed beside copies confirmed current', async () => {
    expect((await finishedWith({ runsConfirmed: 14, runsStored: 0, hoursStored: 0, ensembleFailed: ['pt:45,-93@400'] })).status).toBe(200)
  })
})

const alerts = { locations: 3, checked: 3, unavailable: [], failed: [] }
const trips = { locations: 2, rowsWritten: 9, trendRowsWritten: 1, outcomeRowsWritten: 0, gaugeRowsWritten: 0, volunteerRowsWritten: 0, failed: [] }
const radar = { cells: 3, hoursStored: 1, hoursFailed: [], hoursRemaining: 0, listingFailed: false, pruned: 0 }
const sensors = { devices: 1, stored: 1, offline: [], failed: [] }

/** Per job: a clean run, a partial one, runs with nothing to do, and runs that saved nothing. */
const CASES: [Exclude<Job, 'prune-runs'>, { ok: object[]; savedNothing: object[] }][] = [
  [
    'check-alerts',
    {
      ok: [
        alerts,
        { ...alerts, checked: 1, unavailable: ['a'], failed: ['b'] },
        { ...alerts, locations: 0, checked: 0 },
      ],
      // NWS answering nobody (W3-04), and answers that could not be stored.
      savedNothing: [
        { ...alerts, checked: 0, unavailable: ['a', 'b', 'c'] },
        { ...alerts, checked: 0, failed: ['a', 'b', 'c'] },
      ],
    },
  ],
  [
    'record-trips',
    {
      ok: [
        trips,
        { ...trips, failed: ['a'] },
        { ...trips, rowsWritten: 0, trendRowsWritten: 0, outcomeRowsWritten: 2, failed: ['a'] },
        { ...trips, locations: 0, rowsWritten: 0, trendRowsWritten: 0 },
      ],
      savedNothing: [{ ...trips, rowsWritten: 0, trendRowsWritten: 0, failed: ['a', 'b'] }],
    },
  ],
  [
    'collect-radar',
    {
      ok: [radar, { ...radar, hoursFailed: ['x'] }, { ...radar, hoursStored: 0 }],
      savedNothing: [
        { ...radar, hoursStored: 0, listingFailed: true },
        { ...radar, hoursStored: 0, hoursFailed: ['x'] },
        { ...radar, hoursStored: 0, hoursRemaining: 4 },
      ],
    },
  ],
  [
    'collect-sensors',
    {
      ok: [sensors, { ...sensors, failed: ['x'] }, { ...sensors, stored: 0, offline: ['x'] }],
      savedNothing: [{ ...sensors, stored: 0, failed: ['x'] }],
    },
  ],
]

describe.each(CASES)('POST /api/cron/%s', (name, { ok, savedNothing }) => {
  // Wrapped: an async function returning the bare promise would await the reply.
  async function begin(): Promise<{ reply: Promise<Response> }> {
    const before = jobs.get(name)?.calls ?? 0
    const reply = call(`${origin}/${name}`)
    while ((jobs.get(name)?.calls ?? 0) === before) await new Promise((r) => setImmediate(r))
    return { reply }
  }

  it('answers at the deadline with the outcome unknown and no counts, and runs on', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { reply } = await begin()
    await vi.advanceTimersByTimeAsync(REPLY_BY_MS)
    const res = await reply

    expect(res.status).toBe(200)
    expect(((await res.json()) as Reply).data).toEqual({ complete: false })
    expect(afterResponse).toHaveBeenCalledTimes(1)
    jobs.get(name)!.resolve(ok[0])
  })

  it('reports its counts on a 200 when it saved something or had nothing to do', async () => {
    for (const result of ok) {
      const { reply } = await begin()
      jobs.get(name)!.resolve(result)
      const res = await reply
      expect(res.status, JSON.stringify(result)).toBe(200)
      expect(await res.json()).toEqual({ data: { ...result, complete: true }, error: null, status: 200 })
    }
    expect(afterResponse).not.toHaveBeenCalled()
  })

  it('answers a 500 with its counts when it saved nothing because something failed', async () => {
    for (const result of savedNothing) {
      const { reply } = await begin()
      jobs.get(name)!.resolve(result)
      const res = await reply
      const body = (await res.json()) as Reply
      expect(res.status, JSON.stringify(result)).toBe(500)
      expect(body.data).toEqual({ ...result, complete: true })
      expect(body.error).toBeTruthy()
    }
  })

  it('answers a plain 500 when the job throws, without the error text', async () => {
    const { reply } = await begin()
    jobs.get(name)!.reject(new Error('postgres://user:pw@host'))
    const res = await reply
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal server error', status: 500 })
  })
})

/**
 * The lock on the jobs (TST-02). The list comes from the router, so a new route
 * is covered without being added here, and one that drops `cronGateFailed`
 * fails: with the gate gone from all six, every other test passed.
 */
describe('the CRON_SECRET gate', () => {
  const routes = cronRouter.stack.flatMap((layer) => {
    const route = layer.route
    return route ? route.stack.map((s) => ({ method: s.method.toUpperCase(), path: route.path })) : []
  })
  const calls = (): number => started + [...jobs.values()].reduce((n, j) => n + j.calls, 0)

  it('finds the routes it is meant to cover', () => {
    expect(routes.map((r) => r.path)).toEqual(expect.arrayContaining(['/collect-runs', '/prune-runs']))
    expect(routes.length).toBeGreaterThanOrEqual(6)
  })

  it.each(routes)('$method $path refuses a missing or wrong secret and starts nothing', async ({ method, path }) => {
    const before = calls()
    const attempts: Record<string, string>[] = [{}, { 'x-cron-secret': '' }, { 'x-cron-secret': 'test-cron-secres' }]
    for (const headers of attempts) {
      const res = await fetch(`${origin}${path}`, { method, headers, signal: AbortSignal.timeout(2_000) })
      expect(res.status).toBe(401)
    }
    expect(calls()).toBe(before)
  })

  it.each(routes)('$method $path is a 503 with no secret configured, whatever is sent', async ({ method, path }) => {
    const before = calls()
    delete process.env['CRON_SECRET']
    try {
      const attempts: Record<string, string>[] = [{}, { 'x-cron-secret': 'test-cron-secret' }]
      for (const headers of attempts) {
        const res = await fetch(`${origin}${path}`, { method, headers, signal: AbortSignal.timeout(2_000) })
        expect(res.status).toBe(503)
      }
    } finally {
      process.env['CRON_SECRET'] = 'test-cron-secret'
    }
    expect(calls()).toBe(before)
  })
})
