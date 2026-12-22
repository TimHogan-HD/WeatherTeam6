import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { METADATA_BUDGET_MS, fetchAvailability } from './modelMetadata.js'
import { FETCH_BUDGET_MS, MIN_ATTEMPT_MS, fetchWithRetry } from './openMeteo.js'
import { OPEN_METEO_SLOTS, limitedHost, takeSlot } from './requestSlots.js'

const FORECAST = 'https://api.open-meteo.com/v1/forecast'
const ENSEMBLE = 'https://ensemble-api.open-meteo.com/v1/ensemble'
/** What Open-Meteo was measured to answer at once, per host. */
const UPSTREAM_LIMIT = 5
const HEADERS_MS = 600
const BODY_MS = 400

/**
 * An upstream that refuses as Open-Meteo does. A request counts as open until
 * its body has been sent, not until its headers have.
 */
function openMeteo(): { fetch: typeof fetch; refused: () => number; most: (host: string) => number } {
  const open = new Map<string, number>()
  const most = new Map<string, number>()
  let refused = 0
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  return {
    refused: () => refused,
    most: (host) => most.get(host) ?? 0,
    fetch: async (input) => {
      const host = new URL(String(input)).hostname
      const now = (open.get(host) ?? 0) + 1
      if (now > UPSTREAM_LIMIT) {
        refused += 1
        return new Response(JSON.stringify({ error: true, reason: 'Too many concurrent requests' }), { status: 429 })
      }
      open.set(host, now)
      most.set(host, Math.max(most.get(host) ?? 0, now))
      await wait(HEADERS_MS)
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          await wait(BODY_MS)
          controller.enqueue(new TextEncoder().encode('{"ok":true}'))
          controller.close()
          open.set(host, (open.get(host) ?? 1) - 1)
        },
      })
      return new Response(body, { status: 200 })
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('requests to Open-Meteo at once', () => {
  it('answers a whole collection of 26 with none refused, inside the 25 s reply', async () => {
    const upstream = openMeteo()
    vi.stubGlobal('fetch', upstream.fetch)
    const start = Date.now()
    let finished = 0
    const all = Promise.all(
      Array.from({ length: 26 }, async () => {
        const res = await fetchWithRetry(FORECAST)
        finished = Date.now() - start
        return (await res.json()) as unknown
      }),
    )
    await vi.runAllTimersAsync()

    expect(await all).toEqual(Array.from({ length: 26 }, () => ({ ok: true })))
    expect(upstream.refused()).toBe(0)
    expect(upstream.most('api.open-meteo.com')).toBe(OPEN_METEO_SLOTS)
    expect(finished).toBeLessThan(25_000)
  })

  it('counts each host on its own', async () => {
    const upstream = openMeteo()
    vi.stubGlobal('fetch', upstream.fetch)
    const all = Promise.all([FORECAST, ENSEMBLE].flatMap((url) => Array.from({ length: 4 }, () => fetchWithRetry(url))))
    await vi.runAllTimersAsync()
    await all
    expect(upstream.most('api.open-meteo.com')).toBe(4)
    expect(upstream.most('ensemble-api.open-meteo.com')).toBe(4)
  })

  it('reads every dataset file even while some hang', async () => {
    // The first four asked for at the forecast host: in the queue they would hold every slot.
    const hangs = /api\.open-meteo\.com\/data\/(ncep_gfs013|ncep_gfs025|ncep_hrrr_conus|ecmwf_ifs025)\//
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (input) =>
        hangs.test(String(input))
          ? new Promise<Response>((_, reject) => setTimeout(() => reject(new Error('timed out')), METADATA_BUDGET_MS))
          : new Response(JSON.stringify({ last_run_availability_time: 1_797_969_600 }), { status: 200 }),
      ),
    )
    const pending = fetchAvailability()
    await vi.runAllTimersAsync()
    const { unreadable } = await pending
    expect(unreadable).toEqual([
      'forecast:ecmwf_ifs025',
      'forecast:ncep_gfs013',
      'forecast:ncep_gfs025',
      'forecast:ncep_hrrr_conus',
    ])
  })

  it('leaves other upstreams alone', () => {
    expect(limitedHost(FORECAST)).toBe('api.open-meteo.com')
    expect(limitedHost('https://api.weather.gov/alerts')).toBeNull()
    expect(limitedHost('https://example.test/?u=api.open-meteo.com')).toBeNull()
  })

  it('gives the slot back when a request fails, and while it backs off', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new Error('connection reset')
    })
    vi.stubGlobal('fetch', fetchMock)
    const failing = Promise.allSettled(Array.from({ length: OPEN_METEO_SLOTS }, () => fetchWithRetry(FORECAST)))
    // The first attempts have failed and are backing off: every slot is free.
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(OPEN_METEO_SLOTS)
    const during = await Promise.all(Array.from({ length: OPEN_METEO_SLOTS }, () => takeSlot('api.open-meteo.com', 0)))
    expect(during.every((release) => release !== null)).toBe(true)
    during.forEach((release) => release?.())
    await vi.runAllTimersAsync()
    expect((await failing).every((r) => r.status === 'rejected')).toBe(true)
  })

  it('gives up waiting inside the budget, and the abandoned place does not hold a slot', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const held = await Promise.all(Array.from({ length: OPEN_METEO_SLOTS }, () => takeSlot('api.open-meteo.com', 0)))
    const start = Date.now()
    const settled = fetchWithRetry(FORECAST).catch((err: unknown) => err)
    await vi.runAllTimersAsync()

    expect(((await settled) as Error).message).toBe('fetch budget spent')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(Date.now() - start).toBe(FETCH_BUDGET_MS - MIN_ATTEMPT_MS)

    held.forEach((release) => release?.())
    const again = await Promise.all(Array.from({ length: OPEN_METEO_SLOTS }, () => takeSlot('api.open-meteo.com', 0)))
    expect(again.every((release) => release !== null)).toBe(true)
    again.forEach((release) => release?.())
  })
})
