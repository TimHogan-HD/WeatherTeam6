import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import express from 'express'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CollectSnapshot } from '../lib/runs/collectRuns.js'

/**
 * `POST /api/cron/collect-runs` answers by `COLLECT_REPLY_BY_MS` whether or not
 * the collection has finished, and hands an unfinished one to `afterResponse`
 * rather than dropping it. The collection itself is `collectRuns.test.ts`'s.
 * `POST /api/cron/check-alerts` does the same with `runAlertsCheck`.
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
let alertsStarted = 0
let settleAlerts: (err?: Error) => void = () => {}
vi.mock('../lib/alerts/checkAlerts.js', () => ({
  runAlertsCheck: () => {
    alertsStarted += 1
    return new Promise<void>((resolve, reject) => {
      settleAlerts = (err) => (err ? reject(err) : resolve())
    })
  },
}))
const afterResponse = vi.fn()
vi.mock('../lib/afterResponse.js', () => ({ afterResponse }))

const { cronRouter, COLLECT_REPLY_BY_MS } = await import('./cron.js')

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
let alertsUrl: string

beforeAll(async () => {
  process.env['CRON_SECRET'] = 'test-cron-secret'
  const app = express()
  app.use('/api/cron', cronRouter)
  server = app.listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/api/cron`
  url = `${origin}/collect-runs`
  alertsUrl = `${origin}/check-alerts`
})

afterAll(() => {
  server.close()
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
    expect(COLLECT_REPLY_BY_MS).toBeLessThan(30_000)
  })

  it('answers the snapshot at the deadline and keeps the collection running', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    snapshot.mockReturnValue(base)
    const pending = call()
    // Let the request reach the handler before moving the clock. `vi.waitFor`
    // polls on `setTimeout`, which is faked here, so poll on `setImmediate`.
    const before = started
    while (started === before) await new Promise((r) => setImmediate(r))
    await vi.advanceTimersByTimeAsync(COLLECT_REPLY_BY_MS)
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

    expect(body.data.complete).toBe(true)
    expect(afterResponse).not.toHaveBeenCalled()
  })
})

type AlertsReply = { data: { complete: boolean; refreshFailed: boolean | null } }

describe('POST /api/cron/check-alerts', () => {
  // Wrapped: an async function returning the bare promise would await the reply.
  async function started(): Promise<{ reply: Promise<Response> }> {
    const before = alertsStarted
    const reply = call(alertsUrl)
    while (alertsStarted === before) await new Promise((r) => setImmediate(r))
    return { reply }
  }

  it('answers at the deadline with the outcome unknown, never as a success', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { reply: pending } = await started()
    await vi.advanceTimersByTimeAsync(COLLECT_REPLY_BY_MS)
    const res = await pending
    const body = (await res.json()) as AlertsReply

    expect(res.status).toBe(200)
    expect(body.data).toEqual({ complete: false, refreshFailed: null })
    expect(afterResponse).toHaveBeenCalledTimes(1)
    settleAlerts()
  })

  it('reports a clean run that finishes in time', async () => {
    const { reply: pending } = await started()
    settleAlerts()
    const body = (await (await pending).json()) as AlertsReply

    expect(body.data).toEqual({ complete: true, refreshFailed: false })
    expect(afterResponse).not.toHaveBeenCalled()
  })

  it('reports a failed location as refreshFailed on a 200', async () => {
    const { reply: pending } = await started()
    settleAlerts(new Error('[checkAlerts] 1 error(s): boom'))
    const res = await pending
    const body = (await res.json()) as AlertsReply

    expect(res.status).toBe(200)
    expect(body.data).toEqual({ complete: true, refreshFailed: true })
    expect(afterResponse).not.toHaveBeenCalled()
  })
})
