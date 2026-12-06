import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import type { RainGaugeReadings } from '@weatherteam6/types'
import { GAUGE_FRESH_MS, GAUGE_RETRY_MS, rainGaugesQuery } from './useWeather.js'

const apiGet = vi.fn((_path: string): Promise<RainGaugeReadings> => Promise.reject(new Error('unset')))
vi.mock('../lib/api.js', () => ({ apiGet: (path: string) => apiGet(path), ApiError: class extends Error {} }))

const ID = '11111111-1111-1111-1111-111111111111'

const readings = (over: Partial<RainGaugeReadings>): RainGaugeReadings => ({
  airport: { station: 'OEO', distance_km: 9, answered: true },
  volunteer: { stations: 3, failed: 0 },
  noaa: null,
  days: [],
  ...over,
})

/**
 * Whether a cached answer is asked for again `afterMs` later: `fetchQuery`
 * refetches only past the query's own `staleTime`.
 */
async function refetchedAfter(answer: RainGaugeReadings, afterMs: number): Promise<boolean> {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    apiGet.mockReset()
    apiGet.mockResolvedValue(answer)
    const client = new QueryClient()
    await client.fetchQuery(rainGaugesQuery(ID, true))
    vi.setSystemTime(Date.now() + afterMs)
    await client.fetchQuery(rainGaugesQuery(ID, true))
    return apiGet.mock.calls.length === 2
  } finally {
    vi.useRealTimers()
  }
}

describe('rainGaugesQuery', () => {
  it('keeps an answer from every gauge an hour', async () => {
    expect(await refetchedAfter(readings({}), GAUGE_FRESH_MS - 60_000)).toBe(false)
    expect(await refetchedAfter(readings({}), GAUGE_FRESH_MS + 60_000)).toBe(true)
  })

  // IEM down (2026-12-06): an answer with a silent gauge, kept an hour, said "did not answer" long after it came back.
  it.each([
    ['the airport gauge', { airport: { station: 'OEO', distance_km: 9, answered: false } }],
    ['one volunteer gauge', { volunteer: { stations: 3, failed: 1 } }],
    ['the NOAA gauge', { noaa: { station: '54902', name: 'Sandstone 6 W', distance_km: 4, answered: false } }],
  ] as const)('asks again soon when %s did not answer', async (_name, over) => {
    expect(await refetchedAfter(readings(over), GAUGE_RETRY_MS - 30_000)).toBe(false)
    expect(await refetchedAfter(readings(over), GAUGE_RETRY_MS + 30_000)).toBe(true)
  })
})
