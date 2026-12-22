import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { searchPlaces } from './geocode.js'
import { fetchVolunteerReports } from './cocorahsGauge.js'
import { FETCH_BUDGET_MS, fetchDeterministicHourly } from './openMeteo.js'

/**
 * Requests made in turn inside one function call share one `FETCH_BUDGET_MS`
 * (W3-07). Each test answers its first request 30 s in and reads the time limit
 * the next one is given: with a budget of its own that is 25 s, past the end of
 * the shared one, and the pair could outlast the function's 60 s.
 */

const START = new Date('2026-12-22T12:00:00Z').getTime()
const FIRST_TAKES_MS = 30_000
/** When each attempt would be cut off, from the start. */
let cutOffs: number[] = []
const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START })
  cutOffs = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    cutOffs.push(Date.now() - START + ms)
    return new AbortController().signal
  })
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function answers(first: unknown, rest: unknown): void {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(rest), { status: 200 }))
  fetchMock.mockImplementationOnce(async () => {
    vi.setSystemTime(START + FIRST_TAKES_MS)
    return new Response(JSON.stringify(first), { status: 200 })
  })
}

function expectOneBudget(requests: number): void {
  expect(cutOffs).toHaveLength(requests)
  expect(Math.max(...cutOffs)).toBe(FETCH_BUDGET_MS)
}

describe('requests made in turn share one budget', () => {
  it('fetchDeterministicHourly: the first request and its one-model re-asks', async () => {
    const bare = { utc_offset_seconds: 0, hourly: { time: ['2026-12-22T00:00'], temperature_2m: [1] } }
    answers(bare, bare)
    const result = await fetchDeterministicHourly({ lat: 45, lon: -92, elevation_m: null }, ['gfs_seamless', 'icon_seamless'])
    expect(result.models).toHaveLength(2)
    expectOneBudget(3)
  })

  it('searchPlaces: the second spelling', async () => {
    answers({}, {})
    await searchPlaces('Zzyzx QQ')
    expectOneBudget(2)
  })

  it('fetchVolunteerReports: two months', async () => {
    answers({ data: [] }, { data: [] })
    await fetchVolunteerReports('WI-PC-38', ['2026-11-30'])
    expectOneBudget(2)
  })
})
